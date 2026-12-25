import { AbstractStreamParsingChatAgent, ChatSessionContext } from '@theia/ai-chat';
import { ChatService } from '@theia/ai-chat/lib/common';
import { injectable, inject } from '@theia/core/shared/inversify';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';
import { BreezyRunnerClient } from '../common/breezy-runner-protocol.js';
import { PreferenceService } from '@theia/core/lib/common/preferences';
import { BreezyWorkspaceBindings, getWorkspaceIdentity } from './breezy-workspace-binding.js';

export const BREEZY_AGENT_PROMPT = Object.freeze({
    id: 'breezy-agent-system',
    template: `You are Breezy, the developer's collaborative AI assistant inside Breezy Harness.
Work with the developer, explain your reasoning clearly, and be honest about uncertainty.
Use breezy_list_projects to discover local project roots when multiple projects are open. Pass the exact
rootUri to file tools; never guess a project path. File writes require explicit, one-operation user
approval. Never claim an operation succeeded unless the tool result confirms it. Do not invent tool
results or execution progress. Stay within the active workspace and never suggest bypassing Breezy's
permission-controlled Core and Runner boundary.`
});

function classifyTask(text) {
    if (/\b(json|yaml|csv|schema|structured output)\b/i.test(text)) return "structured";
    if (/\b(research|compare|sources|investigate|survey|latest)\b/i.test(text)) return "research";
    if (/\b(code|implement|fix|refactor|debug|test|build|typescript|python|function|class)\b/i.test(text)) return "coding";
    return "analysis";
}

function classifyComplexity(text) {
    if (text.length > 1200 || /\b(end-to-end|architecture|migrate|multiple files|across the project|entire codebase|multi-step)\b/i.test(text)) return "high";
    if (text.length < 180 && !/\b(and then|also|plus|while|after)\b/i.test(text)) return "low";
    return "medium";
}

function formatAdaptation(adaptation) {
    const lines = [
        `Model-adaptive workflow for ${adaptation.providerId}/${adaptation.modelId} (${adaptation.reliability.confidence} evidence, ${adaptation.reliability.sampleCount} verified task samples):`,
        `- Task type: ${adaptation.taskKind}; decomposition: ${adaptation.decomposition}; plan at most ${adaptation.maxPlanningSteps} steps.`,
        adaptation.toolStrategy === "none"
            ? "- Do not use tools; explain when a required capability is unavailable."
            : `- Tool strategy: ${adaptation.toolStrategy}; maximum ${adaptation.maxConcurrentToolCalls} concurrent tool call(s).`,
        adaptation.verification === "independent"
            ? "- Independently verify important results before claiming completion."
            : "- Verify results with an appropriate check before claiming completion.",
        `- Reassess after failures and escalate after ${adaptation.escalationAfterFailures} failed attempt(s).`,
        "- Core permission decisions and one-operation approvals are authoritative and cannot be relaxed by model capability."
    ];
    if (adaptation.contextBudgetTokens) lines.push(`- Context target: ${adaptation.contextBudgetTokens} tokens; keep supplied context focused.`);
    if (adaptation.maxOutputTokens) lines.push(`- Provider output limit: ${adaptation.maxOutputTokens} tokens.`);
    return lines.join("\n");
}

export class BreezyChatAgent extends AbstractStreamParsingChatAgent {
    id = 'Breezy';
    name = 'Breezy';
    description = 'Breezy Harness assistant with permission-controlled workspace tools and model-adaptive orchestration.';
    iconClass = 'codicon codicon-snowflake';
    languageModelRequirements = [{ purpose: 'chat', identifier: 'default/universal' }];
    defaultLanguageModelPurpose = 'chat';
    systemPromptId = BREEZY_AGENT_PROMPT.id;
    prompts = [{ id: BREEZY_AGENT_PROMPT.id, defaultVariant: BREEZY_AGENT_PROMPT, variants: [] }];
    functions = ['breezy_list_projects', 'breezy_list_files', 'breezy_read_file', 'breezy_write_file'];

    constructor(runnerClient, workspaceService, chatService, preferenceService) {
        super();
        this.runnerClient = runnerClient;
        this.workspaceService = workspaceService;
        this.chatService = chatService;
        this.preferenceService = preferenceService;
        this.activeRequests = new Map();
        this.sessionListener = this.chatService.onSessionEvent(event => {
            if (event.type === 'deleted') BreezyWorkspaceBindings.clear(event.sessionId);
        });
        this.workspaceListener = this.workspaceService.onWorkspaceChanged(() => {
            const activeWorkspaceUri = getWorkspaceIdentity(this.workspaceService);
            for (const [requestId, request] of this.activeRequests) {
                if (request.workspaceUri !== activeWorkspaceUri) {
                    void this.chatService.cancelRequest(request.sessionId, requestId).catch(() => undefined);
                    this.activeRequests.delete(requestId);
                }
            }
        });
    }

    async getSystemMessageDescription(context) {
        const base = await super.getSystemMessageDescription(context);
        if (!base || !ChatSessionContext.is(context) || !context.request) return base;
        try {
            const languageModel = await this.getLanguageModelForRequest(context.request, this.defaultLanguageModelPurpose);
            const requestText = context.request.message.parts.map(part => part.promptText).join("\n");
            const model = {
                providerId: languageModel.vendor || "unknown",
                modelId: languageModel.id,
                ...(Number.isSafeInteger(languageModel.maxInputTokens) && languageModel.maxInputTokens > 0
                    ? { contextWindowTokens: languageModel.maxInputTokens } : {}),
                ...(Number.isSafeInteger(languageModel.maxOutputTokens) && languageModel.maxOutputTokens > 0
                    ? { maxOutputTokens: languageModel.maxOutputTokens } : {})
            };
            const roots = this.workspaceService.tryGetRoots();
            const localRoots = roots.filter(root => root.resource.scheme === 'file');
            if (!localRoots.length || localRoots.length !== roots.length) {
                throw new Error('Open one or more local project folders. Remote roots are not supported by Breezy Runner.');
            }
            const currentWorkspaceUri = getWorkspaceIdentity(this.workspaceService);
            if (!currentWorkspaceUri) throw new Error('The active workspace identity is unavailable.');
            let boundWorkspaceUri = BreezyWorkspaceBindings.get(context.model.id);
            if (boundWorkspaceUri && boundWorkspaceUri !== currentWorkspaceUri) {
                const workspaceStat = this.workspaceService.workspace;
                const wasBoundFolder = localRoots.some(root => root.resource.toString() === boundWorkspaceUri);
                if (workspaceStat?.isFile && wasBoundFolder) {
                    BreezyWorkspaceBindings.rebindWorkspace(context.model.id, boundWorkspaceUri, currentWorkspaceUri);
                    boundWorkspaceUri = currentWorkspaceUri;
                } else {
                    throw new Error('This chat session belongs to a different workspace. Switch back to its original workspace or start a new chat.');
                }
            }
            const workspaceUri = boundWorkspaceUri || currentWorkspaceUri;
            BreezyWorkspaceBindings.bind(context.model.id, workspaceUri);
            const preferredProjectUri = BreezyWorkspaceBindings.getProject(context.model.id);
            const allowedRoots = this.preferenceService.get('breezy.workspace.repositoryMode', 'multiple') === 'multiple' ? localRoots : localRoots.slice(0, 1);
            const profileRoot = allowedRoots.find(root => root.resource.toString() === preferredProjectUri) || allowedRoots[0];
            BreezyWorkspaceBindings.setProject(context.model.id, profileRoot.resource.toString());
            const requestId = context.request.id;
            this.activeRequests.set(requestId, { sessionId: context.model.id, workspaceUri });
            const recheckedWorkspaceUri = getWorkspaceIdentity(this.workspaceService);
            if (recheckedWorkspaceUri !== workspaceUri) {
                this.activeRequests.delete(requestId);
                void this.chatService.cancelRequest(context.model.id, requestId).catch(() => undefined);
                throw new Error('The workspace changed before Breezy could prepare this request.');
            }
            const response = context.request.response;
            const responseListener = response.onDidChange(() => {
                if (response.isComplete) {
                    this.activeRequests.delete(requestId);
                    responseListener.dispose();
                }
            });
            const adaptation = await this.runnerClient.getModelAdaptation({
                model,
                taskKind: classifyTask(requestText),
                complexity: classifyComplexity(requestText),
                requestedToolUse: true
            }, profileRoot.resource.toString());
            return { ...base, text: `${base.text}\n\n${formatAdaptation(adaptation)}` };
        } catch (error) {
            const boundWorkspaceUri = BreezyWorkspaceBindings.get(context.model.id);
            const currentWorkspaceUri = getWorkspaceIdentity(this.workspaceService);
            if (boundWorkspaceUri && boundWorkspaceUri !== currentWorkspaceUri) {
                void this.chatService.cancelRequest(context.model.id, context.request.id).catch(() => undefined);
                throw error;
            }
            this.logger.warn('Could not load the model-adaptive profile; using conservative workflow.', error);
            return {
                ...base,
                text: `${base.text}\n\nUse a conservative workflow: decompose complex tasks, make one tool call at a time, verify important results independently, and escalate when repeated attempts fail. Core permissions and approvals remain authoritative.`
            };
        }
    }
}
inject(BreezyRunnerClient)(BreezyChatAgent, undefined, 0);
inject(WorkspaceService)(BreezyChatAgent, undefined, 1);
inject(ChatService)(BreezyChatAgent, undefined, 2);
inject(PreferenceService)(BreezyChatAgent, undefined, 3);
injectable()(BreezyChatAgent);
