# Theia desktop POC

This directory is an isolated Theia Electron application. It does not replace the React workspace prototype.

## Download prebuilt desktop packages

Windows and Linux packages are built and smoke-tested by GitHub Actions. You do not need Node.js, Yarn, or a local build environment to install a published build.

- **Windows:** download the `.exe` NSIS installer from the GitHub Release.
- **Linux:** download the `.AppImage` or `.deb` package from the GitHub Release.
- **Checksums:** each platform's `SHA256SUMS.txt` accompanies its installers.

A push to `main` or a manual workflow run creates downloadable Actions artifacts. Pushing a version tag matching `v*` builds both platforms and publishes their tested installers as GitHub Release assets. Pull requests run the same packaging and launch smoke tests but do not publish downloads.

See [Theia desktop workflow](../../.github/workflows/theia-desktop-poc.yml).

## Build locally (developers)

From `app/`:

```sh
yarn install
yarn package
```

The bundle step builds the shared Core/Runner runtime into the extension package, stages the restricted Runner entry point, rebuilds Electron native modules, and bundles Theia. Windows produces an NSIS installer; Linux produces an AppImage and Debian package.

## Current Breezy integration

- The custom `@Breezy` chat agent registers four workspace tools: list projects, list files, read files, and write files.
- Tool calls cross a Theia backend RPC boundary. The backend owns the Runner process; the renderer does not spawn it.
- Core evaluates project-scoped permissions and writes permission decisions to a per-project audit journal under the user's home directory. Audit writes are synchronously flushed before an operation is dispatched.
- Workspace reads are allowed by the current project policy. Every write requires an explicit one-operation confirmation in the UI. Denied writes are sent to Core and recorded as denied decisions.
- Runner remains a separate Node process with bounded JSONL messages, restricted environment inheritance, workspace-relative paths, symlink checks, and strict operation limits.
- The desktop tool bridge supports one or more local project folders in a Theia multi-root workspace. Agents can call `breezy_list_projects` to discover roots, then pass the selected `rootUri` to file tools. The backend validates every selected root against the active `.theia-workspace` or `.code-workspace` file before creating a project-scoped Runner.
- Missions are stored under each selected project's `.breezy/missions.json`; the Missions view lets the user switch project context. Switching projects pauses active work in the previous project before loading the next project's mission state.
- Remote workspace roots remain unsupported and are rejected explicitly.
- Developer Mode does not bypass Core permissions or user approval.

## Known boundaries

- The Runner is a restricted prototype, not a production OS sandbox. Do not use this build against untrusted workspaces.
- The connected file tools cover project discovery, file listing, reading, and writing. Mission orchestration, pause/resume, restart recovery, and human review are exposed through the Missions view. Arbitrary shell execution and network access remain disabled.
- The approval prompt is a one-operation confirmation; it does not grant a persistent permission.
- CI packaging/smoke tests do not replace interactive testing on a real desktop. This integration still requires the dedicated CI and desktop validation pass before it can be called verified.
- No merge or adoption decision is implied by a green CI run.

## Existing workspace features

- Reflects Theia's actual workspace roots and invokes Theia's Open Folder command.
- Registers native Theia preferences for Standard/Developer mode and workspace topology.
- Includes Home, Agents, Missions, and Activity views.
- Missions are persisted per project and execute through the Core-owned bounded mission loop using the exact selected model. Users can pause, resume, redirect, cancel, reconcile interrupted operations, and review outcomes before completion.
- Theia AI 1.78.0 includes configurable Ollama/OpenAI model providers. A model must be configured before chat can run. Provider use may incur charges under the user's own account.

## References

- https://theia-ide.org/docs/composing_applications/
- https://theia-ide.org/docs/preferences/
- https://github.com/eclipse-theia/theia/tree/master/examples/electron
- https://www.electron.build/
