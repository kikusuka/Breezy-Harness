import { inject, injectable } from '@theia/core/shared/inversify';
import { Widget } from '@theia/core/lib/browser';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';
import { BreezyRunnerClient } from '../common/breezy-runner-protocol.js';

const MAX_VISIBLE_EVENTS = 200;

export class BreezyActivityWidget extends Widget {
    static ID = 'breezy.activity';

    constructor(workspaceService, runnerClient) {
        super();
        this.workspaceService = workspaceService;
        this.runnerClient = runnerClient;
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
        intro.textContent = 'A read-only view of Core journal events. Sensitive operation content is not exposed here.';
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

    async load() {
        const revision = ++this.loadRevision;
        this.list.replaceChildren();
        const roots = this.workspaceService.tryGetRoots();
        if (roots.length !== 1 || roots[0].resource.scheme !== 'file') {
            this.status.textContent = roots.length
                ? 'Open one local project folder to view its activity.'
                : 'Open a local project folder to view recorded activity.';
            return;
        }
        this.refreshButton.disabled = true;
        try {
            const records = await this.runnerClient.listActivityEvents(MAX_VISIBLE_EVENTS, roots[0].resource.toString());
            if (revision !== this.loadRevision || this.workspaceService.tryGetRoots()[0]?.resource.toString() !== roots[0].resource.toString()) return;
            this.status.textContent = records.length + ' recent journal event(s)' +
                (records.length === MAX_VISIBLE_EVENTS ? ' · latest 200 shown' : '');
            if (!records.length) {
                this.status.textContent = 'The project journal is empty.';
                return;
            }
            for (const record of records) this.renderRecord(record);
        } catch (error) {
            if (revision !== this.loadRevision) return;
            this.status.textContent = error instanceof Error ? error.message : 'Could not read the Core activity journal.';
        } finally {
            this.refreshButton.disabled = false;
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
        sequence.textContent = '#' + record.sequence;
        top.append(type, sequence);
        const timestamp = document.createElement('time');
        timestamp.className = 'breezy-activity-time';
        timestamp.dateTime = record.at;
        timestamp.textContent = new Date(record.at).toLocaleString();
        item.append(top, timestamp);
        if (record.payload && Object.keys(record.payload).length) {
            const payload = document.createElement('pre');
            payload.className = 'breezy-activity-payload';
            const serialized = JSON.stringify(record.payload, null, 2);
            payload.textContent = serialized.length > 1200 ? serialized.slice(0, 1200) + '…' : serialized;
            item.appendChild(payload);
        }
        this.list.appendChild(item);
    }
}

inject(WorkspaceService)(BreezyActivityWidget, undefined, 0);
inject(BreezyRunnerClient)(BreezyActivityWidget, undefined, 1);
injectable()(BreezyActivityWidget);
