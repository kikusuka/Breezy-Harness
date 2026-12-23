import { inject, injectable } from '@theia/core/shared/inversify';
import { Widget } from '@theia/core/lib/browser';
import { FileService } from '@theia/filesystem/lib/browser/file-service';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';

const JOURNAL_NAME = 'events.jsonl';
const MAX_JOURNAL_CHARS = 4 * 1024 * 1024;
const MAX_VISIBLE_EVENTS = 200;

function parseJournal(contents) {
    if (typeof contents !== 'string' || contents.length > MAX_JOURNAL_CHARS) {
        throw new Error('The activity journal exceeds the 4 MiB reader limit.');
    }
    const lines = contents.split('\n');
    const hasPartialTail = lines.length > 1 && lines[lines.length - 1] !== '';
    if (hasPartialTail) lines.pop();
    const records = [];
    for (const [index, line] of lines.entries()) {
        if (!line) continue;
        let record;
        try { record = JSON.parse(line); }
        catch { throw new Error(`The activity journal contains invalid JSON at line ${index + 1}.`); }
        if (!record || !Number.isSafeInteger(record.sequence) || record.sequence < 1
            || typeof record.at !== 'string' || Number.isNaN(Date.parse(record.at))
            || typeof record.type !== 'string') {
            throw new Error(`The activity journal contains an invalid record at line ${index + 1}.`);
        }
        records.push(record);
    }
    return { records, hasPartialTail };
}

export class BreezyActivityWidget extends Widget {
    static ID = 'breezy.activity';

    constructor(workspaceService, fileService) {
        super();
        this.workspaceService = workspaceService;
        this.fileService = fileService;
        this.id = BreezyActivityWidget.ID;
        this.title.label = 'Activity';
        this.title.caption = 'Read-only project event journal';
        this.title.closable = true;
        this.node.classList.add('breezy-activity-widget');

        this.content = document.createElement('section');
        this.content.className = 'breezy-activity-content';
        const headingRow = document.createElement('div');
        headingRow.className = 'breezy-activity-heading';
        const heading = document.createElement('h2');
        heading.textContent = 'Activity';
        this.refreshButton = document.createElement('button');
        this.refreshButton.type = 'button';
        this.refreshButton.textContent = 'Refresh';
        this.refreshButton.addEventListener('click', () => { void this.load(); });
        headingRow.append(heading, this.refreshButton);
        this.content.appendChild(headingRow);

        const intro = document.createElement('p');
        intro.className = 'breezy-activity-intro';
        intro.textContent = 'A read-only view of events recorded by this project. No activity is fabricated.';
        this.content.appendChild(intro);
        this.status = document.createElement('p');
        this.status.className = 'breezy-activity-status';
        this.status.setAttribute('role', 'status');
        this.content.appendChild(this.status);
        this.list = document.createElement('div');
        this.list.className = 'breezy-activity-list';
        this.content.appendChild(this.list);
        this.node.appendChild(this.content);

        this.loadRevision = 0;
        this.workspaceListener = this.workspaceService.onWorkspaceChanged(() => { void this.load(); });
        this.disposed.connect(() => this.workspaceListener.dispose());
        void this.load();
    }

    getJournalUri() {
        const roots = this.workspaceService.tryGetRoots();
        if (roots.length !== 1) return undefined;
        return roots[0].resource.resolve('.breezy').resolve('runtime').resolve(JOURNAL_NAME);
    }

    async load() {
        const revision = ++this.loadRevision;
        const uri = this.getJournalUri();
        this.list.replaceChildren();
        if (!uri) {
            this.status.textContent = this.workspaceService.tryGetRoots().length
                ? 'Open one project folder to view its activity journal.'
                : 'Open a project folder to view recorded activity.';
            return;
        }
        try {
            if (!await this.fileService.exists(uri)) {
                if (revision === this.loadRevision) this.status.textContent = 'No activity journal exists in this project yet.';
                return;
            }
            const raw = await this.fileService.read(uri);
            const parsed = parseJournal(raw.value);
            if (revision !== this.loadRevision || this.getJournalUri()?.toString() !== uri.toString()) return;
            const records = parsed.records.slice(-MAX_VISIBLE_EVENTS).reverse();
            this.status.textContent = `${parsed.records.length} recorded event(s)${parsed.hasPartialTail ? ' · incomplete final line omitted' : ''}${parsed.records.length > MAX_VISIBLE_EVENTS ? ` · showing latest ${MAX_VISIBLE_EVENTS}` : ''}`;
            if (!records.length) {
                this.status.textContent = 'The activity journal is empty.';
                return;
            }
            for (const record of records) this.renderRecord(record);
        } catch (error) {
            if (revision !== this.loadRevision || this.getJournalUri()?.toString() !== uri.toString()) return;
            this.status.textContent = error instanceof Error ? error.message : 'Could not read the activity journal.';
        }
    }

    renderRecord(record) {
        const item = document.createElement('article');
        item.className = 'breezy-activity-item';
        const top = document.createElement('div');
        top.className = 'breezy-activity-item-top';
        const type = document.createElement('strong');
        type.textContent = record.type;
        const sequence = document.createElement('span');
        sequence.textContent = `#${record.sequence}`;
        top.append(type, sequence);
        const timestamp = document.createElement('time');
        timestamp.className = 'breezy-activity-time';
        timestamp.dateTime = record.at;
        timestamp.textContent = new Date(record.at).toLocaleString();
        item.append(top, timestamp);
        if (record.payload !== undefined) {
            const payload = document.createElement('pre');
            payload.className = 'breezy-activity-payload';
            const serialized = JSON.stringify(record.payload, null, 2) ?? '[No payload]';
            payload.textContent = serialized.length > 1200 ? `${serialized.slice(0, 1200)}…` : serialized;
            item.appendChild(payload);
        }
        this.list.appendChild(item);
    }
}

inject(WorkspaceService)(BreezyActivityWidget, undefined, 0);
inject(FileService)(BreezyActivityWidget, undefined, 1);
injectable()(BreezyActivityWidget);
