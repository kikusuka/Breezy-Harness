# Breezy Harness desktop testing checklist

This checklist is for the first external tester. The current downloadable build is a desktop proof of concept with Breezy-specific workspace settings and project-local missions. It is not yet an autonomous coding agent.

## Install

1. Download the artifact for your operating system from the successful **Theia desktop POC** workflow run.
2. Windows: extract the artifact ZIP and run the NSIS installer. Linux: extract the ZIP and run the AppImage (make it executable if needed).
3. Open Breezy Harness and choose **Open project folder**.
4. Open the **Breezy** view from the application view menu if it is not already visible.

## Smoke test

- [ ] App launches without a crash.
- [ ] Open a normal local project folder.
- [ ] File explorer and editor can open and save a file.
- [ ] External file changes appear in the editor after refresh/reopen.
- [ ] Standard and Developer settings modes switch correctly.
- [ ] Repository and agent-context settings can be changed with a project open.
- [ ] Open the **Missions** view.
- [ ] Add two missions with different titles.
- [ ] Mark one complete, then reopen it.
- [ ] Close and relaunch the app, reopen the same project, and verify mission state persisted in `.breezy/missions.json`.
- [ ] Open a different project and verify its mission list is separate.
- [ ] Close the project and verify the UI reports that a project is required rather than showing stale tasks.

## Report a problem

Include OS/version, exact steps, expected result, actual result, and screenshots if useful. Do not include API keys, tokens, passwords, or private project contents.

## Known limitations

- No connected model/provider chat or autonomous agent execution yet.
- Missions are durable project task records, not scheduled agent runs.
- Runner remains a restricted prototype and is not a production OS sandbox.
- No multi-agent orchestration, approval UI, or crash-recovery guarantees.
- This build is for early workflow/UI validation, not production use on untrusted repositories.
