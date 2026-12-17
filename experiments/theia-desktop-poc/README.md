# Theia desktop POC

This directory is an isolated experiment. It does not replace or modify the React workspace prototype.

## Goal

Generate the smallest Theia application with an Electron target, then prove that it builds on Windows and Linux in GitHub Actions before adding Breezy-specific runtime code.

## Current scope

- Generate a minimal Theia application using the official Yeoman generator.
- Build the Electron target on Windows and Linux.
- Keep generated output ephemeral in CI until the generator's current output and dependency graph have been reviewed.
- Do not add model execution, arbitrary terminal access, filesystem permissions, or a production Runner in this first spike.

## Why generation happens in CI

The official Theia guide recommends the Yeoman generator and warns that example manifests can become outdated. CI therefore generates from the pinned generator release rather than committing stale copied manifests. The generated package versions and build output are the evidence for the next decision.

## Known risks

- The generator is interactive; the workflow supplies default answers. If its prompts change, the job should fail and be corrected rather than silently selecting an unintended template.
- Electron native dependencies may require platform-specific toolchains. Linux currently requires GCC 13+ or Clang for the Electron 44 native rebuild.
- A green build is not proof that the app launches correctly. We still need an actual desktop smoke test when a suitable PC is available.

## References

- https://theia-ide.org/docs/composing_applications/
- https://github.com/eclipse-theia/generator-theia-extension
