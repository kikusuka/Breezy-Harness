import { spawn } from 'node:child_process';
import { once } from 'node:events';

const MAX_LINE = 1024 * 1024;
const MAX_PENDING = 64;

export class RunnerProcessHost {
    constructor({ workspaceRoot, runnerEntry, timeoutMs = 15000 }) {
        this.workspaceRoot = workspaceRoot;
        this.runnerEntry = runnerEntry;
        this.timeoutMs = timeoutMs;
        this.pending = new Map();
        this.nextId = 0;
        this.buffer = Buffer.alloc(0);
        this.closed = false;
    }
    async start() {
        if (this.closed) throw new Error('Runner process is closed.');
        if (this.child && this.child.exitCode === null && this.child.signalCode === null) return;
        const child = spawn(process.execPath, [this.runnerEntry, this.workspaceRoot], { cwd: this.workspaceRoot, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        this.child = child;
        child.stdout.on('data', chunk => this.onData(chunk));
        child.stderr.on('data', chunk => { this.stderr = (this.stderr ?? '') + chunk.toString('utf8'); this.stderr = this.stderr.slice(-4096); });
        child.on('error', error => this.failAll(error));
        child.on('close', (code, signal) => this.failAll(new Error('Runner exited (' + code + ', ' + signal + '). ' + (this.stderr ?? ''))));
        try { await once(child, 'spawn'); } catch (error) { this.failAll(error); throw error; }
    }
    async request(request) {
        await this.start();
        if (this.pending.size >= MAX_PENDING) throw new Error('Runner queue is full.');
        const id = String(++this.nextId);
        const line = Buffer.from(JSON.stringify({ ...request, id }) + '\\n');
        if (line.length > MAX_LINE) throw new Error('Runner request exceeds 1 MiB.');
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('Runner request timed out.')); }, this.timeoutMs);
            this.pending.set(id, { resolve, reject, timer });
            this.child.stdin.write(line, error => { if (error) { const item = this.pending.get(id); if (item) { clearTimeout(timer); this.pending.delete(id); reject(error); } } });
        });
    }
    onData(chunk) {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (this.buffer.length > MAX_LINE && this.buffer.indexOf(10) < 0) { this.failAll(new Error('Runner response exceeds 1 MiB.')); this.child.kill(); return; }
        for (;;) {
            const nl = this.buffer.indexOf(10); if (nl < 0) return;
            const line = this.buffer.subarray(0, nl); this.buffer = this.buffer.subarray(nl + 1);
            let response; try { response = JSON.parse(line.toString('utf8')); } catch { this.failAll(new Error('Runner returned invalid JSON.')); this.child.kill(); return; }
            const item = this.pending.get(String(response?.id));
            if (item) { clearTimeout(item.timer); this.pending.delete(String(response.id)); item.resolve(response); }
        }
    }
    failAll(error) { for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(error); } this.pending.clear(); }
    async stop() {
        if (this.closed) return;
        this.closed = true; this.failAll(new Error('Runner stopped.'));
        const child = this.child;
        if (!child || child.exitCode !== null || child.signalCode !== null) return;
        child.stdin.end(); const timer = setTimeout(() => child.kill(), 2000);
        try { await once(child, 'close'); } finally { clearTimeout(timer); }
    }
}
