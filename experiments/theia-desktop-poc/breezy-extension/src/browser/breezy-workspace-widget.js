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
        ], value => this.preferenceService.set('breezy.mode', value, PreferenceScope.User));
        this.settings.appendChild(this.modeSelect.row);

        this.advancedSettings = document.createElement('div');
        this.advancedSettings.className = 'breezy-workspace-advanced-settings';
        this.settings.appendChild(this.advancedSettings);

        this.repositorySelect = this.createSelect('Repositories per workspace', [
            ['single', 'One repository'],
            ['multiple', 'Multiple repositories']
        ], value => this.preferenceService.set('breezy.workspace.repositoryMode', value, PreferenceScope.Workspace));
        this.advancedSettings.appendChild(this.repositorySelect.row);

        this.agentsSelect = this.createSelect('Agents per project', [
            ['single', 'One agent'],
            ['multiple', 'Multiple agents']
        ], value => this.preferenceService.set('breezy.workspace.agentsPerProject', value, PreferenceScope.Workspace));
        this.advancedSettings.appendChild(this.agentsSelect.row);

        this.contextSelect = this.createSelect('Agent context', [
            ['isolated', 'Isolated'],
            ['shared', 'Shared']
        ], value => this.preferenceService.set('breezy.workspace.agentContext', value, PreferenceScope.Workspace));
        this.advancedSettings.appendChild(this.contextSelect.row);

        this.layoutToggle = document.createElement('label');
        this.layoutToggle.className = 'breezy-workspace-toggle';
        this.layoutCheckbox = document.createElement('input');
        this.layoutCheckbox.type = 'checkbox';
        this.layoutCheckbox.addEventListener('change', () => {
            void this.preferenceService.set('breezy.workspace.adaptiveLayout', this.layoutCheckbox.checked, PreferenceScope.Workspace);
        });
        this.layoutToggle.append(this.layoutCheckbox, document.createTextNode('Adaptive layout'));
        this.advancedSettings.appendChild(this.layoutToggle);

        this.settingsNote = document.createElement('p');
        this.settingsNote.className = 'breezy-workspace-settings-note';
        this.settingsNote.textContent = 'Developer Mode reveals more controls. It never bypasses approvals or changes execution permissions.';
        this.settings.appendChild(this.settingsNote);

        const boundary = document.createElement('div');
        boundary.className = 'breezy-workspace-boundary';
        boundary.textContent = 'Agent execution is not connected in this POC yet.';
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
        this.repositorySelect.select.value = this.preferenceService.get('breezy.workspace.repositoryMode', 'single');
        this.agentsSelect.select.value = this.preferenceService.get('breezy.workspace.agentsPerProject', 'multiple');
        this.contextSelect.select.value = this.preferenceService.get('breezy.workspace.agentContext', 'isolated');
        this.layoutCheckbox.checked = this.preferenceService.get('breezy.workspace.adaptiveLayout', true);
    }

    updateWorkspace() {
        const roots = this.workspaceService.tryGetRoots();
        if (!roots.length) {
            this.workspaceValue.textContent = 'No project folder is open.';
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
    }
}

inject(WorkspaceService)(BreezyWorkspaceWidget, undefined, 0);
inject(CommandRegistry)(BreezyWorkspaceWidget, undefined, 1);
inject(PreferenceService)(BreezyWorkspaceWidget, undefined, 2);
injectable()(BreezyWorkspaceWidget);
