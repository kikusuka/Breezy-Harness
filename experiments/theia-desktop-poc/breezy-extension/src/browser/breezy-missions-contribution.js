import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution } from '@theia/core/lib/browser/shell/view-contribution';
import { BreezyMissionsWidget } from './breezy-missions-widget.js';

export class BreezyMissionsContribution extends AbstractViewContribution {
    constructor() {
        super({
            widgetId: BreezyMissionsWidget.ID,
            widgetName: 'Missions',
            toggleCommandId: 'breezy.missions.toggle',
            defaultWidgetOptions: { area: 'main' }
        });
    }
}

injectable()(BreezyMissionsContribution);
