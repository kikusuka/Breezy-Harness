export const MAX_MISSIONS = 500;
export const MAX_MISSION_STORE_BYTES = 1024 * 1024;
export const MAX_MISSION_TITLE_LENGTH = 240;

export function isMission(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        && typeof value.id === 'string' && value.id.length > 0
        && typeof value.title === 'string' && value.title.trim().length > 0
        && value.title.length <= MAX_MISSION_TITLE_LENGTH
        && typeof value.createdAt === 'string' && Number.isFinite(Date.parse(value.createdAt))
        && ['open', 'done'].includes(value.status)
        && (value.runId === undefined || (typeof value.runId === 'string' && value.runId.length > 0))
        && (value.sessionId === undefined || typeof value.sessionId === 'string')
        && (value.requestId === undefined || typeof value.requestId === 'string')
        && (value.providerId === undefined || (typeof value.providerId === 'string' && value.providerId.length > 0))
        && (value.modelId === undefined || (typeof value.modelId === 'string' && value.modelId.length > 0))
        && (value.taskKind === undefined || ['coding', 'analysis', 'research', 'structured'].includes(value.taskKind))
        && (value.recoveryNotes === undefined || (typeof value.recoveryNotes === 'string' && value.recoveryNotes.length <= 4000));
}

export function parseMissions(serialized) {
    if (typeof serialized !== 'string'
        || new TextEncoder().encode(serialized).byteLength > MAX_MISSION_STORE_BYTES) {
        throw new Error('Mission file exceeds the 1 MiB safety limit.');
    }
    let parsed;
    try {
        parsed = JSON.parse(serialized);
    } catch {
        throw new Error('Mission file contains invalid JSON.');
    }
    if (!Array.isArray(parsed) || parsed.length > MAX_MISSIONS || !parsed.every(isMission)
        || new Set(parsed.map(item => item.id)).size !== parsed.length) {
        throw new Error('Mission file has an invalid format.');
    }
    return parsed;
}

export function serializeMissions(items) {
    if (!Array.isArray(items) || items.length > MAX_MISSIONS || !items.every(isMission)
        || new Set(items.map(item => item.id)).size !== items.length) {
        throw new Error('Cannot save an invalid mission list.');
    }
    const serialized = JSON.stringify(items, null, 2) + '\n';
    if (new TextEncoder().encode(serialized).byteLength > MAX_MISSION_STORE_BYTES) {
        throw new Error('Mission file exceeds the 1 MiB safety limit.');
    }
    return serialized;
}
