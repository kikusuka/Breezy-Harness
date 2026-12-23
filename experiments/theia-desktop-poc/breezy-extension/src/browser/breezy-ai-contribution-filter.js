import { FilterContribution } from '@theia/core';
import { Agent } from '@theia/ai-core/lib/common';
import { ChatAgent } from '@theia/ai-chat/lib/common';
import { injectable } from '@theia/core/shared/inversify';
import { BreezyChatAgent } from './breezy-chat-agent.js';

/**
 * Keep the first runtime slice deliberately narrow: only Breezy is exposed in chat.
 * The Theia IDE package contributes other agents and workspace tools; those must not
 * become an alternate path around Breezy Core and Runner permissions.
 */
export class BreezyAiContributionFilter {
    registerContributionFilters(registry) {
        registry.addFilters([Agent, ChatAgent], [
            contribution => contribution.constructor === BreezyChatAgent
        ]);
    }
}

injectable()(BreezyAiContributionFilter);
