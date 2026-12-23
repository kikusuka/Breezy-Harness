import { inject, injectable } from '@theia/core/shared/inversify';
import { Widget } from '@theia/core/lib/browser';
import { CommandRegistry } from '@theia/core/lib/common';
import { FileService } from '@theia/filesystem/lib/browser/file-service';
import { WorkspaceService } from '@theia/workspace/lib/browser/workspace-service';

function readMissionSummary(value) {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length > 500) throw new Error('Mission data is invalid.');
    const open = parsed.filter(item => item && item.status === 'open').length;
    const done = parsed.filter(item => item && item.status === 'done').length;
    return { total: parsed.length, open, done };
}

function readEventCount(value) {
    if (typeof value !== 'string' || value.length > 4 * 1024 * 1024) throw new Error('Activity journal exceeds the reader limit.');
    return value.split('\n').filter(line => line.trim()).length;
}

export class BreezyHomeWidget extends Widget {
    static ID = 'breezy.home';

    constructor(workspaceService, fileService, commandRegistry) {
        super();
        this.workspaceService = workspaceService;
        this.fileService = fileService;
        this.commandRegistry = commandRegistry;
        this.id = BreezyHomeWidget.ID;
        this.title.label = 'Home';
        this.title.caption = 'Breezy workspace overview';
        this.title.closable = true;
        this.node.classList.add('breezy-home-widget');

        this.content = document.createElement('main');
        this.content.className = 'breezy-home-content';
        const eyebrow = document.createElement('div');
        eyebrow.className = 'breezy-home-eyebrow';
        eyebrow.textContent = 'BREEZY HARNESS';
        this.content.appendChild(eyebrow);

        const heading = document.createElement('h1');
        heading.textContent = 'Your work, in one place.';
        this.content.appendChild(heading);
        const intro = document.createElement('p');
        intro.className = 'breezy-home-intro';
        intro.textContent = 'A calm workspace for building with agents under your direction.';
        this.content.appendChild(intro);

        this.projectHeading = document.createElement('h2');
        this.projectHeading.className = 'breezy-home-section-title';
        this.projectHeading.textContent = 'Workspace';
        this.content.appendChild(this.projectHeading);
        this.projects = document.createElement('div');
        this.projects.className = 'breezy-home-projects';
        this.content.appendChild(this.projects);

        this.metrics = document.createElement('div');
        this.metrics.className = 'breezy-home-metrics';
        this.content.appendChild(this.metrics);

        const actionsHeading = document.createElement('h2');
        actionsHeading.className = 'breezy-home-section-title';
        actionsHeading.textContent = 'Pick up where you left off';
        this.content.appendChild(actionsHeading);
        const actions = document.createElement('div');
        actions.className = 'breezy-home-actions';
        this.content.appendChild(actions);
        this.status = document.createElement('p');
        this.status.className = 'breezy-home-status';
        this.status.setAttribute('role', 'status');
        this.content.appendChild(this.status);

        this.createAction(actions, 'Open project folder', 'workspace:openFolder');
        this.createAction(actions, 'Open workspace', 'breezy.workspace.toggle');
        this.createAction(actions, 'Go to Agents', 'breezy.agents.toggle');
        this.createAction(actions, 'View Missions', 'breezy.missions.toggle');
        this.createAction(actions, 'View Activity', 'breezy.activity.toggle');
        this.createAction(actions, 'Open terminal', 'terminal:toggle');

        this.node.appendChild(this.content);
        this.refreshRevision = 0;
        this.workspaceListener = this.workspaceService.onWorkspaceChanged(() => { void this.refresh(); });
        this.disposed.connect(() => this.workspaceListener.dispose());
        void this.refresh();
    }

    createAction(parent, label, commandId) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'breezy-home-action';
        button.textContent = label;
        button.addEventListener('click', async () => {
            this.status.textContent = '';
            button.disabled = true;
            try {
                await this.commandRegistry.executeCommand(commandId);
            } catch (error) {
                this.status.textContent = error instanceof Error ? error.message : 'This action is unavailable.';
            } finally {
                button.disabled = false;
            }
        });
        parent.appendChild(button);
    }

    renderMetric(label, value, detail) {
        const card = document.createElement('article');
        card.className = 'breezy-home-metric';
        const name = document.createElement('span');
        name.className = 'breezy-home-metric-label';
        name.textContent = label;
        const number = document.createElement('strong');
        number.className = 'breezy-home-metric-value';
        number.textContent = value;
        const note = document.createElement('span');
        note.className = 'breezy-home-metric-detail';
        note.textContent = detail;
        card.append(name, number, note);
        this.metrics.appendChild(card);
    }

    async refresh() {
        const revision = ++this.refreshRevision;
        const roots = this.workspaceService.tryGetRoots();
        this.projects.replaceChildren();
        this.metrics.replaceChildren();
        if (!roots.length) {
            const empty = document.createElement('div');
            empty.className = 'breezy-home-empty';
            empty.textContent = 'No project is open yet. Open a folder to make this workspace yours.';
            this.projects.appendChild(empty);
            this.renderMetric('Projects', '0', 'No folder open');
            this.renderMetric('Missions', '—', 'Open a single project to inspect');
            this.renderMetric('Activity', '—', 'No project journal selected');
            this.status.textContent = '';
            return;
        }

        for (const root of roots) {
            const card = document.createElement('article');
            card.className = 'breezy-home-project';
            const name = document.createElement('strong');
            name.textContent = root.name || 'Project';
            const path = document.createElement('span');
            path.textContent = root.resource.toString();
            card.append(name, path);
            this.projects.appendChild(card);
        }
        this.renderMetric('Projects', String(roots.length), roots.length === 1 ? 'One active project' : 'Workspace roots');
        if (roots.length !== 1) {
            this.renderMetric('Missions', '—', 'Open one project to inspect its list');
            this.renderMetric('Activity', '—', 'Open one project to inspect its journal');
            this.status.textContent = 'Project summaries are shown for a single-root workspace to avoid mixing project data.';
            return;
        }

        const root = roots[0].resource;
        const missionUri = root.resolve('.breezy').resolve('missions.json');
        const journalUri = root.resolve('.breezy').resolve('runtime').resolve('events.jsonl');
        const [missionResult, journalResult] = await Promise.allSettled([
            this.fileService.exists(missionUri).then(exists => exists ? this.fileService.read(missionUri) : undefined),
            this.fileService.exists(journalUri).then(exists => exists ? this.fileService.read(journalUri) : undefined)
        ]);
        if (revision !== this.refreshRevision || this.workspaceService.tryGetRoots()[0]?.resource.toString() !== root.toString()) return;

        if (missionResult.status === 'fulfilled' && missionResult.value) {
            try {
                const summary = readMissionSummary(missionResult.value.value);
                this.renderMetric('Missions', String(summary.total), summary.open + ' open · ' + summary.done + ' complete');
            } catch {
                this.renderMetric('Missions', '!', 'Mission file needs attention');
            }
        } else if (missionResult.status === 'rejected') {
            this.renderMetric('Missions', '!', 'Could not read mission file');
        } else {
            this.renderMetric('Missions', '0', 'No mission list yet');
        }

        if (journalResult.status === 'fulfilled' && journalResult.value) {
            try {
                this.renderMetric('Activity', String(readEventCount(journalResult.value.value)), 'Recorded journal entries');
            } catch {
                this.renderMetric('Activity', '!', 'Journal needs attention');
            }
        } else if (journalResult.status === 'rejected') {
            this.renderMetric('Activity', '!', 'Could not read activity journal');
        } else {
            this.renderMetric('Activity', '0', 'No recorded activity yet');
        }
        this.status.textContent = 'Summaries reflect files currently stored in this project. No agent activity is inferred.';
    }
}

inject(WorkspaceService)(BreezyHomeWidget, undefined, 0);
inject(FileService)(BreezyHomeWidget, undefined, 1);
inject(CommandRegistry)(BreezyHomeWidget, undefined, 2);
injectable()(BreezyHomeWidget);
