const sessionWorkspaceUris = new Map();

export const BreezyWorkspaceBindings = Object.freeze({
    bind(sessionId, workspaceUri) {
        if (typeof sessionId !== 'string' || !sessionId.trim()
            || typeof workspaceUri !== 'string' || !workspaceUri.trim()) {
            throw new TypeError('A chat session and workspace URI are required.');
        }
        sessionWorkspaceUris.set(sessionId, workspaceUri);
    },
    get(sessionId) {
        return sessionWorkspaceUris.get(sessionId);
    },
    clear(sessionId) {
        sessionWorkspaceUris.delete(sessionId);
    }
});
