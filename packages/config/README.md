# Breezy configuration core

This package is currently a source-only module at `src/config.js`; it has no persistence or runtime side effects.

## API

- `DEFAULT_CONFIG` — conservative built-in defaults.
- `mergeConfigLayers(...layers)` — merge from lowest to highest precedence.
- `resolveConfig({ user, workspace, project })` — resolve and validate the effective configuration.
- `validateConfig(config)` — reject unknown keys and invalid values.
- `getSettingsProfile(mode)` — return the visibility profile for Standard or Developer Mode.
- `exportConfigProfile(config)` — serialize only schema-validated settings.
- `previewConfigImport(serialized, currentConfig, scope)` — parse, validate, bound input size and return a change list that requires explicit confirmation.

## Configuration precedence

Built-in defaults → user profile → workspace profile → project profile.

Later layers override earlier values. The merge is immutable with respect to its inputs. Unknown keys are rejected instead of silently ignored, and unsafe object keys are rejected.

## Security boundaries

- Developer Mode changes settings visibility only. It does not grant capabilities or bypass permission checks.
- Profile export validates against an allowlisted schema, so unknown fields such as API keys are rejected.
- Import preview never applies or persists settings. A future persistence adapter must show the returned diff and ask for confirmation first.
- Do not put credentials in this configuration model. Use a dedicated secret store when one is implemented.

## Not implemented

Durable storage, schema migrations, settings import/export UI, config-revision persistence, and automatic application of imported profiles are not part of this source-only foundation yet.
