# Theia desktop POC

This directory is an isolated experiment. It does not replace or modify the React workspace prototype.

## Goal

Prove that a minimal Theia Electron application can install and build on Windows and Linux in GitHub Actions before adding Breezy-specific runtime code.

## Application setup

The `app/package.json` is a deliberately small Theia application manifest based on the official Theia "Build your own IDE/Tool" guide and the official Electron example. It uses matching, pinned Theia package versions and declares the Electron version expected by that Theia release.

We do not run the Yeoman generator in CI. The generator is valid for creating both applications and extensions, but its interactive prompts made the previous CI invocation unreliable: the workflow passed an unsupported option, did not provide a usable interactive terminal, and then incorrectly expected a root-level package.json. The generator's output was therefore never a valid application build input.

## CI checks

- Install the pinned Theia dependencies with Yarn classic.
- Verify the Electron target, Electron integration package, and build script.
- Rebuild Electron native modules and bundle the application on Windows and Linux.
- Use Clang for the Linux native rebuild, as recommended by Theia for Electron 44+.

A successful build does not prove the desktop app launches correctly. We still need a real launch/smoke test on a suitable PC.

## Scope boundaries

- No model execution, arbitrary terminal access, filesystem permissions, or production Runner in this spike.
- No changes to the React workspace prototype.
- No merge or adoption decision is implied by a green CI build.

## References

- https://theia-ide.org/docs/composing_applications/
- https://github.com/eclipse-theia/theia/tree/master/examples/electron
- https://github.com/eclipse-theia/generator-theia-extension
