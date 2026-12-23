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
- Adds a dedicated Agents workspace with an honest disconnected-execution state and task-brief drafting/copying.
- Adds Theia AI chat with a single custom `@Breezy` agent and configurable Ollama/OpenAI model providers.
- Provides controls for repository count, agents per project, agent context sharing and adaptive layout. Values are stored through Theia's preference service at user/workspace scope.
- Developer Mode reveals the advanced topology controls. It does not grant execution permissions or bypass approvals.
- The Agents view remains a task-brief and run-control shell. The Theia AI chat is a separate conversation surface; it does not yet create missions or execute agent tasks.

## Scope boundaries

- The `@Breezy` chat agent can converse with a configured model, but has no tools and cannot inspect or modify project files, run commands, start missions, or control agents.
- The Runner process is connected to a trusted Theia backend for bounded read operations, but the Core permission gateway is not yet wired into that desktop backend. Do not expose Runner operations to the model until that enforcement and durable audit path are connected.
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

## Theia AI runtime (first slice)

The desktop application includes Theia AI 1.78.0, the Theia AI chat/configuration UI, and the OpenAI and Ollama provider extensions. The custom `@Breezy` chat agent is the only chat agent exposed in this POC. Built-in Theia IDE agents are filtered out so their workspace tools cannot become an alternate execution path around Breezy's permission model. The Breezy agent currently has an empty tool list.

For a no-cloud-cost setup, configure a local Ollama model in AI Configuration. OpenAI is optional and may incur provider charges under the user's own account. No provider is silently selected or substituted; a model must be configured before chat can run. Do not place API keys in project files or commit them.

This slice proves model-backed conversation only. It does not prove autonomous coding, tool execution, Runner permission enforcement, or durable agent runs.
