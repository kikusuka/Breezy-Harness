import { ContainerModule } from '@theia/core/shared/inversify';
import { WebSocketConnectionProvider } from '@theia/core/lib/browser/messaging';
import { BreezyRunnerPath, BreezyRunnerService } from '../common/breezy-runner-protocol.js';
import { PreferenceContribution } from '@theia/core/lib/common/preferences';
import { bindViewContribution } from '@theia/core/lib/browser/shell/view-contribution';
import { WidgetFactory } from '@theia/core/lib/browser/widget-manager';
import { BreezyWorkspaceWidget } from './breezy-workspace-widget.js';
import { BreezyViewContribution } from './breezy-view-contribution.js';
import { BreezyMissionsWidget } from './breezy-missions-widget.js';
import { BreezyMissionsContribution } from './breezy-missions-contribution.js';
import { BreezyActivityWidget } from './breezy-activity-widget.js';
import { BreezyActivityContribution } from './breezy-activity-contribution.js';
import { breezyPreferenceSchema } from './breezy-preferences.js';
import './style/breezy-workspace.css';
import './style/breezy-missions.css';
import './style/breezy-activity.css';

export default new ContainerModule(bind => {
    bind(BreezyRunnerService).toDynamicValue(ctx => ctx.container.get(WebSocketConnectionProvider).createProxy(BreezyRunnerPath)).inSingletonScope();
    bind(PreferenceContribution).toConstantValue({ schema: breezyPreferenceSchema });
    bindViewContribution(bind, BreezyViewContribution);
    bindViewContribution(bind, BreezyMissionsContribution);
    bindViewContribution(bind, BreezyActivityContribution);
    bind(BreezyWorkspaceWidget).toSelf();
    bind(BreezyMissionsWidget).toSelf();
    bind(BreezyActivityWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: BreezyMissionsWidget.ID,
        createWidget: () => ctx.container.get(BreezyMissionsWidget)
    }));
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: BreezyActivityWidget.ID,
        createWidget: () => ctx.container.get(BreezyActivityWidget)
    }));
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: BreezyWorkspaceWidget.ID,
        createWidget: () => ctx.container.get(BreezyWorkspaceWidget)
    }));
});
