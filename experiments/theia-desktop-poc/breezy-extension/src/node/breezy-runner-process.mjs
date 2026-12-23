import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';

const MAX_LINE = 1024 * 1024;
const MAX_FILE = 1024 * 1024;

function within(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

async function handle(root, request) {
  const id = request?.id ?? null;
  try {
    if (!request || typeof request !== 'object' || Array.isArray(request) || typeof id !== 'string') throw Object.assign(new Error('Invalid request.'), { code: 'INVALID_REQUEST' });
    if (request.method === 'status') return { id, ok: true, result: { state: 'ready', protocolVersion: 1, capabilities: ['workspace.list', 'workspace.read'] } };
    if (!['list', 'read'].includes(request.method)) throw Object.assign(new Error('Only status, list, and read are available in this desktop integration.'), { code: 'METHOD_NOT_ALLOWED' });
    const rel = request.path ?? '.';
    if (typeof rel !== 'string' || rel.includes('\\0') || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel) || rel.split(/[\\\\/]+/).includes('..')) throw Object.assign(new Error('Workspace-relative paths only.'), { code: 'INVALID_PATH' });
    const target = await realpath(path.resolve(root, rel));
    if (!within(root, target)) throw Object.assign(new Error('Path resolves outside the workspace.'), { code: 'OUTSIDE_WORKSPACE' });
    const info = await lstat(target);
    if (request.method === 'list') {
      if (!info.isDirectory()) throw Object.assign(new Error('Path is not a directory.'), { code: 'NOT_DIRECTORY' });
      const entries = await readdir(target, { withFileTypes: true });
      return { id, ok: true, result: entries.map(e => ({ name: e.name, kind: e.isDirectory() ? 'directory' : e.isFile() ? 'file' : e.isSymbolicLink() ? 'symlink' : 'other' })) };
    }
    if (!info.isFile()) throw Object.assign(new Error('Path is not a regular file.'), { code: 'NOT_FILE' });
    if (info.size > MAX_FILE) throw Object.assign(new Error('File exceeds 1 MiB.'), { code: 'FILE_TOO_LARGE' });
    return { id, ok: true, result: { content: await readFile(target, 'utf8') } };
  } catch (error) {
    return { id, ok: false, error: { code: error?.code ?? 'OPERATION_FAILED', message: error instanceof Error ? error.message : 'Unknown failure.' } };
  }
}

const rootArg = process.argv[2];
if (!rootArg) { process.stderr.write('Workspace root required.\\n'); process.exit(2); }
const root = await realpath(path.resolve(rootArg));
if (!(await lstat(root)).isDirectory()) { process.stderr.write('Workspace root must be a directory.\\n'); process.exit(2); }
let buffer = Buffer.alloc(0);
let queue = Promise.resolve();
process.stdin.on('data', chunk => {
  buffer = Buffer.concat([buffer, chunk]);
  if (buffer.length > MAX_LINE && buffer.indexOf(10) < 0) { process.stdout.write(JSON.stringify({ id: null, ok: false, error: { code: 'REQUEST_TOO_LARGE', message: 'Request exceeds 1 MiB.' } }) + '\\n'); buffer = Buffer.alloc(0); return; }
  for (;;) {
    const nl = buffer.indexOf(10); if (nl < 0) break;
    const line = buffer.subarray(0, nl); buffer = buffer.subarray(nl + 1);
    if (line.length > MAX_LINE) { process.stdout.write(JSON.stringify({ id: null, ok: false, error: { code: 'REQUEST_TOO_LARGE', message: 'Request exceeds 1 MiB.' } }) + '\\n'); continue; }
    queue = queue.then(async () => {
      let request; try { request = JSON.parse(line.toString('utf8')); } catch { process.stdout.write(JSON.stringify({ id: null, ok: false, error: { code: 'INVALID_JSON', message: 'Invalid JSON.' } }) + '\\n'); return; }
      process.stdout.write(JSON.stringify(await handle(root, request)) + '\\n');
    });
  }
});
