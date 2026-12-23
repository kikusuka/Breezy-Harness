import { ContainerModule } from '@theia/core/shared/inversify';
import { BackendApplicationContribution } from '@theia/core/lib/node';
import { ConnectionHandler, JsonRpcConnectionHandler } from '@theia/core/lib/common/messaging';
import { BreezyRunnerPath } from '../common/breezy-runner-protocol.js';
import { BreezyRunnerBackend } from './breezy-runner-backend.js';

export default new ContainerModule(bind => {
    bind(BreezyRunnerBackend).toSelf().inSingletonScope();
    bind(BackendApplicationContribution).toService(BreezyRunnerBackend);
    bind(ConnectionHandler).toDynamicValue(ctx =>
        new JsonRpcConnectionHandler(BreezyRunnerPath, () => ctx.container.get(BreezyRunnerBackend))
    ).inSingletonScope();
});
