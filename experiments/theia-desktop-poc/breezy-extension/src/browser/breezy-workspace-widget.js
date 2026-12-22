import { inject, injectable } from '@theia/core/shared/inversify';
import { Widget } from '@theia/core/lib/browser';
import { CommandRegistry } from '@theia/core/lib/common';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';

export class BreezyWorkspaceWidget extends Widget {
    static ID = 'breezy.workspace';

    constructor(workspaceService, commandRegistry) {
        super();
        this.workspaceService = workspaceService;
        this.commandRegistry = commandRegistry;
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

        const boundary = document.createElement('div');
        boundary.className = 'breezy-workspace-boundary';
        boundary.textContent = 'Agent execution is not connected in this POC yet.';
        this.content.appendChild(boundary);

        this.node.appendChild(this.content);
        this.updateWorkspace();
        this.workspaceListener = this.workspaceService.onWorkspaceChanged(() => this.updateWorkspace());
        this.disposed.connect(() => this.workspaceListener.dispose());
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
injectable()(BreezyWorkspaceWidget);
