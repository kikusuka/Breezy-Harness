import { ContainerModule } from '@theia/core/shared/inversify';
import { CommandContribution } from '@theia/core/lib/common';
import { bindViewContribution } from '@theia/core/lib/browser/shell/view-contribution';
import { WidgetFactory } from '@theia/core/lib/browser/widget-manager';
import { BreezyWorkspaceWidget } from './breezy-workspace-widget.js';
import { BreezyViewContribution } from './breezy-view-contribution.js';
import './style/breezy-workspace.css';

export default new ContainerModule(bind => {
    bindViewContribution(bind, BreezyViewContribution);
    bind(BreezyWorkspaceWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: BreezyWorkspaceWidget.ID,
        createWidget: () => ctx.container.get(BreezyWorkspaceWidget)
    }));
});
