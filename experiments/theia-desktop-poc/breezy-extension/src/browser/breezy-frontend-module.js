import { ContainerModule } from '@theia/core/shared/inversify';
import { FilterContribution } from '@theia/core';
import { Agent } from '@theia/ai-core/lib/common';
import { ChatAgent } from '@theia/ai-chat/lib/common';
import { BreezyChatAgent } from './breezy-chat-agent.js';
import { BreezyAiContributionFilter } from './breezy-ai-contribution-filter.js';
import { PreferenceContribution } from '@theia/core/lib/common/preferences';
import { bindViewContribution } from '@theia/core/lib/browser/shell/view-contribution';
import { WidgetFactory } from '@theia/core/lib/browser/widget-manager';
import { BreezyWorkspaceWidget } from './breezy-workspace-widget.js';
import { BreezyViewContribution } from './breezy-view-contribution.js';
import { BreezyMissionsWidget } from './breezy-missions-widget.js';
import { BreezyMissionsContribution } from './breezy-missions-contribution.js';
import { BreezyActivityWidget } from './breezy-activity-widget.js';
import { BreezyActivityContribution } from './breezy-activity-contribution.js';
import { BreezyHomeWidget } from './breezy-home-widget.js';
import { BreezyHomeContribution } from './breezy-home-contribution.js';
import { BreezyAgentsWidget } from './breezy-agents-widget.js';
import { BreezyAgentsContribution } from './breezy-agents-contribution.js';
import { breezyPreferenceSchema } from './breezy-preferences.js';
import './style/breezy-workspace.css';
import './style/breezy-missions.css';
import './style/breezy-activity.css';
import './style/breezy-home.css';
import './style/breezy-agents.css';

export default new ContainerModule(bind => {
    bind(BreezyChatAgent).toSelf().inSingletonScope();
    bind(Agent).toService(BreezyChatAgent);
    bind(ChatAgent).toService(BreezyChatAgent);
    bind(FilterContribution).to(BreezyAiContributionFilter).inSingletonScope();
    bind(PreferenceContribution).toConstantValue({ schema: breezyPreferenceSchema });
    bindViewContribution(bind, BreezyViewContribution);
    bindViewContribution(bind, BreezyMissionsContribution);
    bindViewContribution(bind, BreezyActivityContribution);
    bindViewContribution(bind, BreezyHomeContribution);
    bindViewContribution(bind, BreezyAgentsContribution);
    bind(BreezyWorkspaceWidget).toSelf();
    bind(BreezyMissionsWidget).toSelf();
    bind(BreezyActivityWidget).toSelf();
    bind(BreezyHomeWidget).toSelf();
    bind(BreezyAgentsWidget).toSelf();
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: BreezyMissionsWidget.ID,
        createWidget: () => ctx.container.get(BreezyMissionsWidget)
    }));
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: BreezyActivityWidget.ID,
        createWidget: () => ctx.container.get(BreezyActivityWidget)
    }));
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: BreezyHomeWidget.ID,
        createWidget: () => ctx.container.get(BreezyHomeWidget)
    }));
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: BreezyAgentsWidget.ID,
        createWidget: () => ctx.container.get(BreezyAgentsWidget)
    }));
    bind(WidgetFactory).toDynamicValue(ctx => ({
        id: BreezyWorkspaceWidget.ID,
        createWidget: () => ctx.container.get(BreezyWorkspaceWidget)
    }));
});
