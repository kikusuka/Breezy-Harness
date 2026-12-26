import { inject, injectable } from '@theia/core/shared/inversify';
import { Widget } from '@theia/core/lib/browser';
import { CommandRegistry } from '@theia/core/lib/common';
import { PreferenceScope, PreferenceService } from '@theia/core/lib/common/preferences';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';

export class BreezyWorkspaceWidget extends Widget {
    static ID = 'breezy.workspace';

    constructor(workspaceService, commandRegistry, preferenceService) {
        super();
        this.workspaceService = workspaceService;
        this.commandRegistry = commandRegistry;
        this.preferenceService = preferenceService;
        this.id = BreezyWorkspaceWidget.ID;
        this.title.label = 'Breezy';
        this.title.caption = 'Breezy Harness workspace';
        this.title.closable = true;
        this.node.classList.add('breezy-workspace-widget');

        this.content = document.createElement('div');
        this.content.className = 'breezy-workspace-content';

        const heading = document.createElement('h2');
        heading.textContent = 'Breezy Harness';
        this.content.appendChild(heading);

        const description = document.createElement('p');
        description.className = 'breezy-workspace-description';
        description.textContent = 'Your workspace, with agents working under your direction.';
        this.content.appendChild(description);

        const actionsLabel = document.createElement('div');
        actionsLabel.className = 'breezy-workspace-section-label';
        actionsLabel.textContent = 'QUICK ACCESS';
        this.content.appendChild(actionsLabel);

        const actions = document.createElement('div');
        actions.className = 'breezy-workspace-actions';
        this.content.appendChild(actions);
        this.actionStatus = document.createElement('p');
        this.actionStatus.className = 'breezy-workspace-action-status';
        this.actionStatus.setAttribute('role', 'status');

        this.createAction(actions, 'Home', 'breezy.home.toggle');
        this.createAction(actions, 'Agents', 'breezy.agents.toggle');
        this.createAction(actions, 'Open file', 'workbench.action.files.openFile');
        this.createAction(actions, 'Missions', 'breezy.missions.toggle');
        this.createAction(actions, 'Activity', 'breezy.activity.toggle');
        this.createAction(actions, 'Terminal', 'terminal:toggle');
        this.createAction(actions, 'Settings', 'preferences:open');
        actions.appendChild(this.actionStatus);

        const workspaceLabel = document.createElement('div');
        workspaceLabel.className = 'breezy-workspace-section-label';
        workspaceLabel.textContent = 'PROJECT WORKSPACE';
        this.content.appendChild(workspaceLabel);

        this.workspaceValue = document.createElement('div');
        this.workspaceValue.className = 'breezy-workspace-value';
        this.content.appendChild(this.workspaceValue);

        const openButton = document.createElement('button');
        openButton.className = 'breezy-workspace-open';
        openButton.type = 'button';
        openButton.textContent = 'Open project folder';
        openButton.addEventListener('click', () => {
            void this.commandRegistry.executeCommand('workspace:openFolder');
        });
        this.content.appendChild(openButton);

        const addFolderButton = document.createElement('button');
        addFolderButton.className = 'breezy-workspace-open';
        addFolderButton.type = 'button';
        addFolderButton.textContent = 'Add folder to workspace';
        addFolderButton.addEventListener('click', async () => {
            try {
                await this.commandRegistry.executeCommand('workspace:addFolder');
            } catch (error) {
                this.actionStatus.textContent = error instanceof Error ? error.message : 'Could not add a project folder.';
            }
        });
        this.content.appendChild(addFolderButton);

        const settingsLabel = document.createElement('div');
        settingsLabel.className = 'breezy-workspace-section-label';
        settingsLabel.textContent = 'WORKSPACE SETTINGS';
        this.content.appendChild(settingsLabel);

        this.settings = document.createElement('div');
        this.settings.className = 'breezy-workspace-settings';
        this.content.appendChild(this.settings);

        this.modeSelect = this.createSelect('Settings mode', [
            ['standard', 'Standard'],
            ['developer', 'Developer']
        ], value => this.setPreference('breezy.mode', value, PreferenceScope.User));
        this.settings.appendChild(this.modeSelect.row);

        this.advancedSettings = document.createElement('div');
        this.advancedSettings.className = 'breezy-workspace-advanced-settings';
        this.settings.appendChild(this.advancedSettings);

        this.repositorySelect = this.createSelect('Repositories per workspace', [
            ['single', 'One repository'],
            ['multiple', 'Multiple repositories']
        ], value => this.setPreference('breezy.workspace.repositoryMode', value, PreferenceScope.Workspace));
        this.advancedSettings.appendChild(this.repositorySelect.row);

        this.agentsSelect = this.createSelect('Agents per project', [
            ['single', 'One agent'],
            ['multiple', 'Multiple agents']
        ], value => this.setPreference('breezy.workspace.agentsPerProject', value, PreferenceScope.Workspace));
        this.advancedSettings.appendChild(this.agentsSelect.row);

        this.contextSelect = this.createSelect('Agent context', [
            ['isolated', 'Isolated'],
            ['shared', 'Shared']
        ], value => this.setPreference('breezy.workspace.agentContext', value, PreferenceScope.Workspace));
        this.advancedSettings.appendChild(this.contextSelect.row);

        this.executionSelect = this.createSelect('Worker execution', [
            ['sequential', 'Sequential'],
            ['parallel', 'Parallel']
        ], value => this.setPreference('breezy.workspace.executionMode', value, PreferenceScope.Workspace));
        this.advancedSettings.appendChild(this.executionSelect.row);

        this.layoutToggle = document.createElement('label');
        this.layoutToggle.className = 'breezy-workspace-toggle';
        this.layoutCheckbox = document.createElement('input');
        this.layoutCheckbox.type = 'checkbox';
        this.layoutCheckbox.addEventListener('change', () => {
            void this.setPreference('breezy.workspace.adaptiveLayout', this.layoutCheckbox.checked, PreferenceScope.Workspace);
        });
        this.layoutToggle.append(this.layoutCheckbox, document.createTextNode('Adaptive layout'));
        this.advancedSettings.appendChild(this.layoutToggle);

        this.settingsNote = document.createElement('p');
        this.settingsNote.className = 'breezy-workspace-settings-note';
        this.settingsNote.textContent = 'Agent count, context sharing, and worker execution mode control delegated mission teams. Repository scope controls which local project roots are available. Adaptive layout is still a saved preference only. Developer Mode never bypasses approvals.';
        this.settings.appendChild(this.settingsNote);
        this.settingsError = document.createElement('p');
        this.settingsError.className = 'breezy-workspace-settings-error';
        this.settingsError.setAttribute('role', 'alert');
        this.settings.appendChild(this.settingsError);

        const boundary = document.createElement('div');
        boundary.className = 'breezy-workspace-boundary';
        boundary.textContent = 'Workspace tools use Core and Runner. Writes and declared project checks require one-time approval; arbitrary shell commands are disabled.';
        this.content.appendChild(boundary);

        this.node.appendChild(this.content);
        this.updateWorkspace();
        this.updateSettings();
        this.workspaceListener = this.workspaceService.onWorkspaceChanged(() => this.updateWorkspace());
        this.preferenceListener = this.preferenceService.onPreferenceChanged(event => {
            if (event.preferenceName.startsWith('breezy.')) this.updateSettings();
        });
        this.disposed.connect(() => {
            this.workspaceListener.dispose();
            this.preferenceListener.dispose();
        });
    }

    createAction(parent, label, commandId) {
        const button = document.createElement('button');
        button.className = 'breezy-workspace-action';
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click', async () => {
            this.actionStatus.textContent = '';
            button.disabled = true;
            try {
                await this.commandRegistry.executeCommand(commandId);
            } catch (error) {
                this.actionStatus.textContent = error instanceof Error ? error.message : `Could not open ${label.toLowerCase()}.`;
            } finally {
                button.disabled = false;
            }
        });
        parent.appendChild(button);
    }

    async setPreference(key, value, scope) {
        this.settingsError.textContent = '';
        try {
            await this.preferenceService.set(key, value, scope);
        } catch (error) {
            this.settingsError.textContent = error instanceof Error ? error.message : 'Could not save this setting.';
            this.updateSettings();
        }
    }

    createSelect(label, options, onChange) {
        const row = document.createElement('label');
        row.className = 'breezy-workspace-setting-row';
        const caption = document.createElement('span');
        caption.textContent = label;
        const select = document.createElement('select');
        select.className = 'breezy-workspace-select';
        for (const [value, text] of options) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = text;
            select.appendChild(option);
        }
        select.addEventListener('change', () => { void onChange(select.value); });
        row.append(caption, select);
        return { row, select };
    }

    updateSettings() {
        const mode = this.preferenceService.get('breezy.mode', 'standard');
        this.modeSelect.select.value = mode;
        this.advancedSettings.hidden = mode !== 'developer';
        this.repositorySelect.select.value = this.preferenceService.get('breezy.workspace.repositoryMode', 'multiple');
        this.agentsSelect.select.value = this.preferenceService.get('breezy.workspace.agentsPerProject', 'multiple');
        this.contextSelect.select.value = this.preferenceService.get('breezy.workspace.agentContext', 'isolated');
        this.executionSelect.select.value = this.preferenceService.get('breezy.workspace.executionMode', 'sequential');
        this.layoutCheckbox.checked = this.preferenceService.get('breezy.workspace.adaptiveLayout', true);
        const hasWorkspace = this.workspaceService.tryGetRoots().length > 0;
        for (const control of [
            this.repositorySelect.select,
            this.agentsSelect.select,
            this.contextSelect.select,
            this.executionSelect.select,
            this.layoutCheckbox
        ]) {
            control.disabled = !hasWorkspace;
        }
        if (!hasWorkspace) {
            this.settingsNote.textContent = 'Open a project folder to configure workspace-scoped options.';
        } else {
            this.settingsNote.textContent = 'Agent count, context sharing, and worker execution mode control delegated mission teams. Repository scope controls which local project roots are available. Adaptive layout is still a saved preference only. Developer Mode never bypasses approvals.';
        }
    }

    updateWorkspace() {
        const roots = this.workspaceService.tryGetRoots();
        if (!roots.length) {
            this.workspaceValue.textContent = 'No project folder is open.';
            this.updateSettings();
            return;
        }
        this.workspaceValue.replaceChildren();
        for (const root of roots) {
            const item = document.createElement('div');
            item.className = 'breezy-workspace-root';
            item.textContent = root.name || root.resource.toString();
            item.title = root.resource.toString();
            this.workspaceValue.appendChild(item);
        }
        this.updateSettings();
    }
}

inject(WorkspaceService)(BreezyWorkspaceWidget, undefined, 0);
inject(CommandRegistry)(BreezyWorkspaceWidget, undefined, 1);
inject(PreferenceService)(BreezyWorkspaceWidget, undefined, 2);
injectable()(BreezyWorkspaceWidget);
