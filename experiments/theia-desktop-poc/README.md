# Theia desktop POC

This directory is an isolated Theia Electron application. It does not replace the React workspace prototype.

## Build and package

From `app/`:

```sh
yarn install
yarn package
```

The bundle step builds the shared Core/Runner runtime into the extension package, stages the restricted Runner entry point, rebuilds Electron native modules, and bundles Theia. Windows produces an NSIS installer; Linux produces an AppImage.

## Current Breezy integration

- The custom `@Breezy` chat agent registers three workspace tools: list files, read files, and write files.
- Tool calls cross a Theia backend RPC boundary. The backend owns the Runner process; the renderer does not spawn it.
- Core evaluates project-scoped permissions and writes permission decisions to a per-project audit journal under the user's home directory. Audit writes are synchronously flushed before an operation is dispatched.
- Workspace reads are allowed by the current project policy. Every write requires an explicit one-operation confirmation in the UI. Denied writes are sent to Core and recorded as denied decisions.
- Runner remains a separate Node process with bounded JSONL messages, restricted environment inheritance, workspace-relative paths, symlink checks, and strict operation limits.
- The desktop tool bridge currently supports exactly one local file workspace root. Multi-root and remote workspaces are rejected rather than guessed.
- Developer Mode does not bypass Core permissions or user approval.

## Known boundaries

- The Runner is a restricted prototype, not a production OS sandbox. Do not use this build against untrusted workspaces.
- The connected tools cover file listing, reading, and writing only. Arbitrary shell execution, network access, mission orchestration, cancellation/recovery, and independent verification are not exposed by this slice.
- The approval prompt is a one-operation confirmation; it does not grant a persistent permission.
- CI packaging/smoke tests do not replace interactive testing on a real desktop. This integration still requires the dedicated CI and desktop validation pass before it can be called verified.
- No merge or adoption decision is implied by a green CI run.

## Existing workspace features

- Reflects Theia's actual workspace roots and invokes Theia's Open Folder command.
- Registers native Theia preferences for Standard/Developer mode and workspace topology.
- Includes Home, Agents, Missions, and Activity views.
- User-created mission records remain a local task list in `.breezy/missions.json`; they do not yet launch agents or coordinate execution.
- Theia AI 1.78.0 includes configurable Ollama/OpenAI model providers. A model must be configured before chat can run. Provider use may incur charges under the user's own account.

## References

- https://theia-ide.org/docs/composing_applications/
- https://theia-ide.org/docs/preferences/
- https://github.com/eclipse-theia/theia/tree/master/examples/electron
- https://www.electron.build/
