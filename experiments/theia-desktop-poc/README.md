# Theia desktop POC

This directory is an isolated experiment. It does not replace or modify the React workspace prototype.

## Goal

Prove that a minimal Theia Electron application can be packaged and launched on Windows and Linux in GitHub Actions before adding Breezy-specific runtime code. The local `breezy-extension/` package now contributes a small native Theia view; it is the first real Breezy-specific UI extension in this POC.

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

## Scope boundaries

- The Breezy view reflects Theia's actual open workspace and invokes Theia's existing Open Folder command.
- No model execution, arbitrary terminal access, filesystem permissions, or production Runner in this spike.
- The Runner prototype is separate and is not connected to this UI.
- No changes to the React workspace prototype.
- A launch smoke test does not replace interactive testing on a real desktop.
- No merge or adoption decision is implied by a green CI run.

## References

- https://theia-ide.org/docs/composing_applications/
- https://github.com/eclipse-theia/theia/tree/master/examples/electron
- https://www.electron.build/
