import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution } from '@theia/core/lib/browser/shell/view-contribution';
import { BreezyAgentsWidget } from './breezy-agents-widget.js';

export class BreezyAgentsContribution extends AbstractViewContribution {
    constructor() {
        super({
            widgetId: BreezyAgentsWidget.ID,
            widgetName: 'Agents',
            toggleCommandId: 'breezy.agents.toggle',
            defaultWidgetOptions: { area: 'main' }
        });
    }
}

injectable()(BreezyAgentsContribution);
