import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const runnerEntry = fileURLToPath(new URL('../src/node/breezy-runner-process.mjs', import.meta.url));
let temp, workspace, child, pending = Buffer.alloc(0), sequence = 0;
const responses = new Map();
before(async () => {
  temp = await mkdtemp(path.join(os.tmpdir(), 'breezy-theia-runner-'));
  workspace = path.join(temp, 'project');
  await mkdir(workspace);
  await writeFile(path.join(workspace, 'hello.txt'), 'hello');
  child = spawn(process.execPath, [runnerEntry, workspace], { stdio: ['pipe', 'pipe', 'pipe'], shell: false });
  await once(child, 'spawn');
  child.stdout.on('data', chunk => {
    pending = Buffer.concat([pending, chunk]);
    for (;;) {
      const nl = pending.indexOf(10); if (nl < 0) break;
      const line = pending.subarray(0, nl); pending = pending.subarray(nl + 1);
      const response = JSON.parse(line.toString('utf8'));
      const resolve = responses.get(String(response.id));
      if (resolve) { responses.delete(String(response.id)); resolve(response); }
    }
  });
});
after(async () => {
  child?.stdin.end();
  if (child && child.exitCode === null && child.signalCode === null) {
    const timer = setTimeout(() => child.kill(), 1000);
    try { await once(child, 'close'); } finally { clearTimeout(timer); }
  }
  await rm(temp, { recursive: true, force: true });
});
function request(method, requestPath) {
  const id = String(++sequence);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { responses.delete(id); reject(new Error('Runner test timed out')); }, 3000);
    responses.set(id, value => { clearTimeout(timer); resolve(value); });
    child.stdin.write(JSON.stringify({ id, method, path: requestPath }) + '\n');
  });
}
test('reports ready and lists the selected workspace', async () => {
  assert.equal((await request('status')).result.state, 'ready');
  const listing = await request('list', '.');
  assert.equal(listing.ok, true);
  assert.ok(listing.result.some(entry => entry.name === 'hello.txt'));
});
test('reads workspace files and refuses writes and traversal', async () => {
  assert.deepEqual((await request('read', 'hello.txt')).result, { content: 'hello' });
  assert.equal((await request('write', 'hello.txt')).error.code, 'METHOD_NOT_ALLOWED');
  assert.equal((await request('read', '../outside.txt')).error.code, 'INVALID_PATH');
  assert.equal(await readFile(path.join(workspace, 'hello.txt'), 'utf8'), 'hello');
});
