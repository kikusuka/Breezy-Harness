const sessionWorkspaceUris = new Map();
const sessionProjectUris = new Map();

export function getWorkspaceIdentity(workspaceService) {
    const workspaceUri = workspaceService?.workspace?.resource?.toString();
    if (typeof workspaceUri === 'string' && workspaceUri) return workspaceUri;
    const roots = workspaceService?.tryGetRoots?.() || [];
    return roots.map(root => root.resource.toString()).sort().join('|') || undefined;
}


export const BreezyWorkspaceBindings = Object.freeze({
    bind(sessionId, workspaceUri) {
        if (typeof sessionId !== 'string' || !sessionId.trim()
            || typeof workspaceUri !== 'string' || !workspaceUri.trim()) {
            throw new TypeError('A chat session and workspace URI are required.');
        }
        const existing = sessionWorkspaceUris.get(sessionId);
        if (existing && existing !== workspaceUri) {
            throw new Error('This chat session is bound to a different workspace. Open its original workspace to continue.');
        }
        sessionWorkspaceUris.set(sessionId, workspaceUri);
    },
    get(sessionId) {
        return sessionWorkspaceUris.get(sessionId);
    },
    rebindWorkspace(sessionId, expectedWorkspaceUri, nextWorkspaceUri) {
        if (sessionWorkspaceUris.get(sessionId) !== expectedWorkspaceUri
            || typeof nextWorkspaceUri !== 'string' || !nextWorkspaceUri.trim()) {
            throw new Error('The chat session workspace binding changed before it could be upgraded.');
        }
        sessionWorkspaceUris.set(sessionId, nextWorkspaceUri);
    },
    setProject(sessionId, projectUri) {
        if (typeof sessionId !== 'string' || !sessionId.trim()
            || typeof projectUri !== 'string' || !projectUri.trim()) {
            throw new TypeError('A chat session and project URI are required.');
        }
        sessionProjectUris.set(sessionId, projectUri);
    },
    getProject(sessionId) {
        return sessionProjectUris.get(sessionId);
    },
    clear(sessionId) {
        sessionWorkspaceUris.delete(sessionId);
        sessionProjectUris.delete(sessionId);
    }
});
