import { PreferenceScope } from '@theia/core/lib/common/preferences';

export const breezyPreferenceSchema = {
    properties: {
        'breezy.mode': {
            type: 'string',
            enum: ['standard', 'developer'],
            default: 'standard',
            scope: PreferenceScope.User,
            description: 'Choose which Breezy settings are visible. This never changes execution permissions.'
        },
        'breezy.workspace.repositoryMode': {
            type: 'string',
            enum: ['single', 'multiple'],
            default: 'multiple',
            scope: PreferenceScope.Workspace,
            description: 'Choose whether Breezy agent tools can access one or all local project roots in this workspace.'
        },
        'breezy.workspace.agentsPerProject': {
            type: 'string',
            enum: ['single', 'multiple'],
            default: 'multiple',
            scope: PreferenceScope.Workspace,
            description: 'Allow one or multiple agents to work on a project.'
        },
        'breezy.workspace.agentContext': {
            type: 'string',
            enum: ['isolated', 'shared'],
            default: 'isolated',
            scope: PreferenceScope.Workspace,
            description: 'Choose whether agents have isolated or explicitly shared context.'
        },
        'breezy.workspace.executionMode': {
            type: 'string',
            enum: ['sequential', 'parallel'],
            default: 'sequential',
            scope: PreferenceScope.Workspace,
            description: 'Choose whether delegated workers run one at a time or concurrently.'
        },
        'breezy.workspace.adaptiveLayout': {
            type: 'boolean',
            default: true,
            scope: PreferenceScope.Workspace,
            description: 'Allow Breezy to suggest layout changes based on the current task.'
        }
    }
};
