export const BreezyRunnerService = Symbol('BreezyRunnerService');
export const BreezyRunnerPath = '/services/breezy-runner';

/** @typedef {{ id: string; method: 'status' | 'list' | 'read'; path?: string }} BreezyRunnerRequest */
/** @typedef {{ id: string; ok: boolean; result?: unknown; error?: { code: string; message: string } }} BreezyRunnerResponse */

/** @typedef {{ request(request: BreezyRunnerRequest): Promise<BreezyRunnerResponse> }} BreezyRunnerService */
