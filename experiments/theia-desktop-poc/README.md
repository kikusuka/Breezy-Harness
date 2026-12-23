# Theia desktop POC

This directory is an isolated experiment. It does not replace or modify the React workspace prototype.

## Goal

Prove that a minimal Theia Electron application can be packaged and launched on Windows and Linux in GitHub Actions before adding Breezy-specific runtime code. The local `breezy-extension/` package contributes the first native Breezy workspace view.

## Build and package

From `app/`:

```sh
yarn install
yarn package
```

The package script rebuilds Electron native modules, bundles the Theia application, and invokes electron-builder. Windows produces an NSIS installer; Linux produces an AppImage. The unpacked application directories are retained in `app/dist/` for CI smoke tests.

## CI checks

- Install dependencies and verify the Electron entry point and packager configuration.
- Rebuild native modules and bundle the application on Windows and Linux.
- Produce an OS-native desktop package on each runner.
- Launch the unpacked packaged application for a short smoke-test window.
- Upload the generated packages and unpacked app directories as workflow artifacts (90-day retention).

Artifacts are attached to the successful **Theia desktop POC** GitHub Actions run. They are experimental, unsigned builds and are not production releases.

## Current Breezy workspace view

- Reflects Theia's actual open workspace roots and invokes Theia's existing Open Folder command.
- Registers native Theia preferences for Standard/Developer mode and workspace topology.
- Adds a Home dashboard with live workspace, mission and journal summaries.
- Adds a dedicated Agents workspace with an honest disconnected-runtime state and task-brief drafting/copying.
- Provides controls for repository count, agents per project, agent context sharing and adaptive layout. Values are stored through Theia's preference service at user/workspace scope.
- Developer Mode reveals the advanced topology controls. It does not grant execution permissions or bypass approvals.
- Agent execution is not connected in this POC. The Agents view is a UI shell: it does not create agents, send prompts, or start runs.

## Scope boundaries

- No model execution, arbitrary terminal access, production Runner, or permission enforcement in this UI.
- The Runner prototype is separate and is not connected to this UI.
- No changes to the React workspace prototype.
- A launch smoke test does not replace interactive testing on a real desktop.
- No merge or adoption decision is implied by a green CI run.

## References

- https://theia-ide.org/docs/composing_applications/
- https://theia-ide.org/docs/preferences/
- https://github.com/eclipse-theia/theia/tree/master/examples/electron
- https://www.electron.build/

## Project-local missions

The Breezy extension includes a Missions view for one open project folder. User-created task records are stored in `.breezy/missions.json` inside that project and reload when the workspace is reopened. The view supports adding, completing, and reopening tasks. It is a local task list only: it does not start agents, run commands, or claim mission execution. The file is limited to 500 records and 1 MiB; malformed or oversized data is reported instead of being silently replaced.
