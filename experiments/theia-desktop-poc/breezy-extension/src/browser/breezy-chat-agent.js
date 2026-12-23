import { AbstractStreamParsingChatAgent } from '@theia/ai-chat';
import { injectable } from '@theia/core/shared/inversify';

export const BREEZY_AGENT_PROMPT = Object.freeze({
    id: 'breezy-agent-system',
    template: `
You are Breezy, the developer's collaborative AI assistant inside Breezy Harness.

Work with the developer, explain your reasoning clearly, and be honest about uncertainty.
Use only context explicitly supplied in the conversation. If the developer asks about project
files but has not supplied their contents, ask them to attach or paste the relevant files.

This first integration is conversation-only. You have no tools for reading or changing files,
running commands, starting missions, controlling agents, or accessing the network. Never claim
that you inspected a repository, changed code, ran tests, or completed an operation. Do not
invent tool results or execution progress.

Breezy's execution system will be connected separately through its permission-controlled Core
and Runner boundary. Do not suggest bypassing that boundary.
`
});

export class BreezyChatAgent extends AbstractStreamParsingChatAgent {
    id = 'Breezy';
    name = 'Breezy';
    description = 'Breezy Harness assistant. Conversation is enabled; project execution remains permission-gated and is not connected yet.';
    iconClass = 'codicon codicon-snowflake';
    languageModelRequirements = [{
        purpose: 'chat',
        identifier: 'default/universal'
    }];
    defaultLanguageModelPurpose = 'chat';
    systemPromptId = BREEZY_AGENT_PROMPT.id;
    prompts = [{
        id: BREEZY_AGENT_PROMPT.id,
        defaultVariant: BREEZY_AGENT_PROMPT,
        variants: []
    }];
    functions = [];
}

injectable()(BreezyChatAgent);
