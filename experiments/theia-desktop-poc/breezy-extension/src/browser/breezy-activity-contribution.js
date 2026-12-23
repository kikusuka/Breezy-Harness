import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution } from '@theia/core/lib/browser/shell/view-contribution';
import { BreezyActivityWidget } from './breezy-activity-widget.js';

export class BreezyActivityContribution extends AbstractViewContribution {
    constructor() {
        super({
            widgetId: BreezyActivityWidget.ID,
            widgetName: 'Activity',
            toggleCommandId: 'breezy.activity.toggle',
            defaultWidgetOptions: { area: 'main' }
        });
    }
}

injectable()(BreezyActivityContribution);
