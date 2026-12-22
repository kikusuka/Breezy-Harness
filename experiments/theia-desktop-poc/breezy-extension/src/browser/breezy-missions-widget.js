import { inject, injectable } from '@theia/core/shared/inversify';
import { Widget } from '@theia/core/lib/browser';
import { FileService } from '@theia/filesystem/lib/browser/file-service';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';

const MAX_MISSIONS = 500;
const STORE_NAME = 'missions.json';

function isMission(value) {
    return value && typeof value.id === 'string' && value.id.length > 0
        && typeof value.title === 'string' && value.title.trim().length > 0 && value.title.length <= 240
        && typeof value.createdAt === 'string' && Number.isFinite(Date.parse(value.createdAt))
        && ['open', 'done'].includes(value.status);
}

export class BreezyMissionsWidget extends Widget {
    static ID = 'breezy.missions';

    constructor(workspaceService, fileService) {
        super();
        this.workspaceService = workspaceService;
        this.fileService = fileService;
        this.id = BreezyMissionsWidget.ID;
        this.title.label = 'Missions';
        this.title.caption = 'Project-local mission list';
        this.title.closable = true;
        this.node.classList.add('breezy-missions-widget');
        this.items = [];
        this.writeQueue = Promise.resolve();

        this.content = document.createElement('section');
        this.content.className = 'breezy-missions-content';
        const heading = document.createElement('h2');
        heading.textContent = 'Missions';
        this.content.appendChild(heading);
        const intro = document.createElement('p');
        intro.className = 'breezy-missions-intro';
        intro.textContent = 'Keep project work visible and recoverable. These are local task records, not agent runs.';
        this.content.appendChild(intro);

        this.form = document.createElement('form');
        this.form.className = 'breezy-missions-form';
        this.input = document.createElement('input');
        this.input.type = 'text';
        this.input.maxLength = 240;
        this.input.required = true;
        this.input.placeholder = 'What needs to get done?';
        this.input.setAttribute('aria-label', 'Mission title');
        this.submit = document.createElement('button');
        this.submit.type = 'submit';
        this.submit.textContent = 'Add mission';
        this.form.append(this.input, this.submit);
        this.form.addEventListener('submit', event => {
            event.preventDefault();
            void this.addMission();
        });
        this.content.appendChild(this.form);

        this.status = document.createElement('p');
        this.status.className = 'breezy-missions-status';
        this.status.setAttribute('role', 'status');
        this.content.appendChild(this.status);
        this.list = document.createElement('div');
        this.list.className = 'breezy-missions-list';
        this.content.appendChild(this.list);
        this.node.appendChild(this.content);

        this.workspaceListener = this.workspaceService.onWorkspaceChanged(() => { void this.load(); });
        this.disposed.connect(() => this.workspaceListener.dispose());
        void this.load();
    }

    getStoreUri() {
        const roots = this.workspaceService.tryGetRoots();
        if (roots.length !== 1) return undefined;
        return roots[0].resource.resolve('.breezy').resolve(STORE_NAME);
    }

    async load() {
        const uri = this.getStoreUri();
        this.items = [];
        if (!uri) {
            this.status.textContent = this.workspaceService.tryGetRoots().length
                ? 'Open one project folder to use its mission list.'
                : 'Open a project folder to create project-local missions.';
            this.render();
            return;
        }
        try {
            if (await this.fileService.exists(uri)) {
                const raw = await this.fileService.read(uri);
                if (raw.value.length > 1024 * 1024) throw new Error('Mission file exceeds the 1 MiB safety limit.');
                const parsed = JSON.parse(raw.value);
                if (!Array.isArray(parsed) || parsed.length > MAX_MISSIONS || !parsed.every(isMission)
                    || new Set(parsed.map(item => item.id)).size !== parsed.length) {
                    throw new Error('Mission file has an invalid format.');
                }
                this.items = parsed;
            }
            this.status.textContent = 'Saved in .breezy/missions.json';
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not read project missions.';
        }
        this.render();
    }

    async persist(uri, snapshot) {
        if (!uri) throw new Error('Open exactly one project folder before saving missions.');
        const folder = uri.parent;
        if (!await this.fileService.exists(folder)) await this.fileService.createFolder(folder);
        const serialized = JSON.stringify(snapshot, null, 2) + '\n';
        if (new TextEncoder().encode(serialized).byteLength > 1024 * 1024) {
            throw new Error('Mission file exceeds the 1 MiB safety limit.');
        }
        await this.fileService.write(uri, serialized);
    }

    async enqueuePersist() {
        // Capture the destination at interaction time so a workspace switch
        // cannot redirect a queued write into a different project.
        const uri = this.getStoreUri();
        const snapshot = this.items.map(item => ({ ...item }));
        this.writeQueue = this.writeQueue.catch(() => undefined).then(() => this.persist(uri, snapshot));
        return this.writeQueue;
    }

    async addMission() {
        const title = this.input.value.trim();
        if (!title) return;
        if (this.items.length >= MAX_MISSIONS) {
            this.status.textContent = 'This project has reached the 500-mission limit.';
            return;
        }
        this.items = [...this.items, {
            id: globalThis.crypto.randomUUID(),
            title,
            status: 'open',
            createdAt: new Date().toISOString()
        }];
        this.input.value = '';
        this.render();
        try {
            await this.enqueuePersist();
            this.status.textContent = 'Mission saved in this project.';
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not save mission.';
            await this.load();
        }
    }

    async toggleMission(id) {
        this.items = this.items.map(item => item.id === id
            ? { ...item, status: item.status === 'done' ? 'open' : 'done' }
            : item);
        this.render();
        try {
            await this.enqueuePersist();
            this.status.textContent = 'Mission updated.';
        } catch (error) {
            this.status.textContent = error instanceof Error ? error.message : 'Could not update mission.';
            await this.load();
        }
    }

    render() {
        this.list.replaceChildren();
        for (const item of this.items) {
            const row = document.createElement('label');
            row.className = 'breezy-mission-row';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = item.status === 'done';
            checkbox.addEventListener('change', () => { void this.toggleMission(item.id); });
            const title = document.createElement('span');
            title.textContent = item.title;
            if (item.status === 'done') title.classList.add('is-done');
            row.append(checkbox, title);
            this.list.appendChild(row);
        }
    }
}

inject(WorkspaceService)(BreezyMissionsWidget, undefined, 0);
inject(FileService)(BreezyMissionsWidget, undefined, 1);
injectable()(BreezyMissionsWidget);
