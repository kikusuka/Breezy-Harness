import { injectable } from '@theia/core/shared/inversify';
import { AbstractViewContribution } from '@theia/core/lib/browser/shell/view-contribution';
import { BreezyHomeWidget } from './breezy-home-widget.js';

export class BreezyHomeContribution extends AbstractViewContribution {
    constructor() {
        super({
            widgetId: BreezyHomeWidget.ID,
            widgetName: 'Home',
            toggleCommandId: 'breezy.home.toggle',
            defaultWidgetOptions: { area: 'main' }
        });
    }
}

injectable()(BreezyHomeContribution);
