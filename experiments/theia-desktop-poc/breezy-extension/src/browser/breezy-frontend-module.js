import { ContainerModule } from '@theia/core/shared/inversify';
import { PreferenceContribution } from '@theia/core/lib/common/preferences';
import { bindViewContribution } from '@theia/core/lib/browser/shell/view-contribution';
import { WidgetFactory } from '@theia/core/lib/browser/widget-manager';
import { BreezyWorkspaceWidget } from './breezy-workspace-widget.js';
import { BreezyViewContribution } from './breezy-view-contribution.js';
import { breezyPreferenceSchema } from './breezy-preferences.js';
import './style/breezy-workspace.css';

export default new ContainerModule(bind => {
    bind(PreferenceContribution).toConstantValue({ schema: breezyPreferenceSchema });
    bindViewContribution(bind, BreezyViewContribution);
    bind(BreezyWorkspaceWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: BreezyWorkspaceWidget.ID,
        createWidget: () => ctx.container.get(BreezyWorkspaceWidget)
    }));
});
