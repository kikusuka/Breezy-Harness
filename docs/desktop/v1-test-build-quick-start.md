# Breezy Harness desktop test build

This is the Theia/Electron desktop candidate for V1 testing. It is a test build, not a signed public release.

## Download

1. Open the repository's **Actions** tab.
2. Open the successful **Theia desktop POC** workflow run for the candidate commit.
3. Download the artifact for your operating system:
   - `breezy-harness-poc-Linux`
   - `breezy-harness-poc-Windows`
4. Extract the downloaded ZIP.
5. Verify the files against `SHA256SUMS.txt` before running them.

Linux verification:

```bash
sha256sum -c SHA256SUMS.txt
```

Windows PowerShell verification:

```powershell
Get-FileHash .\<installer-file>.exe -Algorithm SHA256
```

Compare the displayed hash with the matching entry in `SHA256SUMS.txt`.

## Install and launch

### Windows

Run the generated NSIS installer (`*.exe`) and follow the installer prompts. If you are inspecting the unpacked build instead, launch `win-unpacked\breezy-harness-poc.exe`.

### Linux

Make the generated AppImage executable, then launch it:

```bash
chmod +x ./*.AppImage
./*.AppImage
```

## First use

1. Open a single local project folder.
2. Configure and select a ready model in Theia's AI model settings/chat UI. Breezy does not silently switch to another model if the selected one is unavailable.
3. Open the Missions view from Home or the command palette.
4. Create a mission and start it.
5. Review each one-time approval request in the Missions panel. Writes and process commands are denied unless explicitly approved.
6. Project checks may use declared package scripts named `test`, `build`, `typecheck`, `lint`, or `check`. The Runner does not accept arbitrary shell commands, installs, command chaining, or extra arguments.

## V1 boundaries

- One local project folder and one active mission model are supported at a time.
- Multi-repository, multi-agent, and adaptive-layout controls are saved preferences only; those execution modes are not active yet.
- The Runner is not an OS-level sandbox. An approved package script executes project code as the current OS user.
- Mission transcripts remain inspectable after restart, but an in-progress model loop is not automatically resumed. Interrupted tool operations require explicit reconciliation and are never replayed automatically.
- A successful command or tool result does not prove the overall code change is correct. Review the diff and run the relevant checks yourself.

Report defects with the exact workflow run, operating system, steps to reproduce, and relevant log output.
