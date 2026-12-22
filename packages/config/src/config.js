const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

export const DEFAULT_CONFIG = Object.freeze({
  schemaVersion: 1,
  mode: "standard",
  workspace: Object.freeze({
    repositoryMode: "single",
    agentsPerProject: "multiple",
    agentContext: "isolated",
    adaptiveLayout: true,
  }),
});

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function mergeInto(target, source, path = "config") {
  if (!isRecord(source)) {
    throw new TypeError(`${path} must be an object`);
  }
  for (const key of Object.keys(source)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new TypeError(`Unsafe configuration key: ${path}.${key}`);
    }
    const value = source[key];
    if (isRecord(value)) {
      const current = isRecord(target[key]) ? target[key] : {};
      target[key] = mergeInto({ ...current }, value, `${path}.${key}`);
    } else {
      target[key] = value;
    }
  }
  return target;
}

/** Merge configuration layers from lowest to highest precedence. */
export function mergeConfigLayers(...layers) {
  return layers.reduce((merged, layer, index) => {
    if (layer === undefined || layer === null) return merged;
    return mergeInto(merged, layer, `layer[${index}]`);
  }, {});
}

/** Resolve defaults → user → workspace → project and validate the result. */
export function resolveConfig({ user, workspace, project } = {}) {
  const config = mergeConfigLayers(DEFAULT_CONFIG, user, workspace, project);
  validateConfig(config);
  return Object.freeze({
    ...config,
    workspace: Object.freeze({ ...config.workspace }),
  });
}

export function validateConfig(config) {
  if (!isRecord(config)) throw new TypeError("config must be an object");
  const allowedRoot = new Set(["schemaVersion", "mode", "workspace"]);
  for (const key of Object.keys(config)) {
    if (!allowedRoot.has(key)) throw new TypeError(`Unknown configuration key: ${key}`);
  }
  if (config.schemaVersion !== 1) {
    throw new TypeError("Unsupported configuration schemaVersion");
  }
  if (!["standard", "developer"].includes(config.mode)) {
    throw new TypeError("mode must be standard or developer");
  }
  if (!isRecord(config.workspace)) throw new TypeError("workspace must be an object");

  const allowedWorkspace = new Set([
    "repositoryMode",
    "agentsPerProject",
    "agentContext",
    "adaptiveLayout",
  ]);
  for (const key of Object.keys(config.workspace)) {
    if (!allowedWorkspace.has(key)) {
      throw new TypeError(`Unknown workspace configuration key: ${key}`);
    }
  }
  const { repositoryMode, agentsPerProject, agentContext, adaptiveLayout } = config.workspace;
  if (!["single", "multiple"].includes(repositoryMode)) {
    throw new TypeError("workspace.repositoryMode must be single or multiple");
  }
  if (!["single", "multiple"].includes(agentsPerProject)) {
    throw new TypeError("workspace.agentsPerProject must be single or multiple");
  }
  if (!["isolated", "shared"].includes(agentContext)) {
    throw new TypeError("workspace.agentContext must be isolated or shared");
  }
  if (typeof adaptiveLayout !== "boolean") {
    throw new TypeError("workspace.adaptiveLayout must be a boolean");
  }
  return true;
}

/** Mode changes affect settings visibility only, never runtime permissions. */
export function getSettingsProfile(mode) {
  if (!["standard", "developer"].includes(mode)) {
    throw new TypeError("mode must be standard or developer");
  }
  return mode === "developer"
    ? Object.freeze({ profile: "developer", showAdvanced: true, showDiagnostics: true })
    : Object.freeze({ profile: "standard", showAdvanced: false, showDiagnostics: false });
}

function collectChanges(current, imported, prefix = "") {
  const changes = [];
  const keys = new Set([...Object.keys(current), ...Object.keys(imported)]);
  for (const key of [...keys].sort()) {
    const path = prefix ? `${prefix}.${key}` : key;
    const before = current[key];
    const after = imported[key];
    if (isRecord(before) && isRecord(after)) {
      changes.push(...collectChanges(before, after, path));
    } else if (!Object.is(before, after)) {
      changes.push(Object.freeze({ path, from: before, to: after }));
    }
  }
  return changes;
}

/** Export only validated, schema-known settings. Secret fields are not part of this schema. */
export function exportConfigProfile(config) {
  validateConfig(config);
  return JSON.stringify(config, null, 2);
}

/**
 * Parse and validate an imported profile without applying it. The caller must
 * show the returned changes and obtain confirmation before persisting it.
 */
export function previewConfigImport(serialized, currentConfig, scope = "user") {
  if (typeof serialized !== "string" || serialized.length > 64 * 1024 || new TextEncoder().encode(serialized).byteLength > 64 * 1024) {
    throw new TypeError("Configuration profile must be a string no larger than 64 KiB.");
  }
  if (!["user", "workspace", "project"].includes(scope)) {
    throw new TypeError("Configuration import scope must be user, workspace or project.");
  }
  validateConfig(currentConfig);
  let imported;
  try {
    imported = JSON.parse(serialized);
  } catch {
    throw new TypeError("Configuration profile must contain valid JSON.");
  }
  validateConfig(imported);
  return Object.freeze({
    scope,
    requiresConfirmation: true,
    config: Object.freeze({ ...imported, workspace: Object.freeze({ ...imported.workspace }) }),
    changes: Object.freeze(collectChanges(currentConfig, imported)),
  });
}
