import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution } from '@theia/core/lib/browser/shell/view-contribution';
import { BreezyWorkspaceWidget } from './breezy-workspace-widget.js';

export class BreezyViewContribution extends AbstractViewContribution {
    constructor() {
        super({
            widgetId: BreezyWorkspaceWidget.ID,
            widgetName: 'Breezy',
            toggleCommandId: 'breezy.workspace.toggle',
            defaultWidgetOptions: { area: 'left' }
        });
    }
}

injectable()(BreezyViewContribution);
