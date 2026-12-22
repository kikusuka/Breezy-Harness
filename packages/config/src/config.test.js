import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  exportConfigProfile,
  getSettingsProfile,
  mergeConfigLayers,
  previewConfigImport,
  resolveConfig,
  validateConfig,
} from "./config.js";

describe("Breezy configuration", () => {
  it("applies project values over workspace, user and defaults", () => {
    const result = resolveConfig({
      user: { mode: "developer", workspace: { repositoryMode: "multiple" } },
      workspace: { workspace: { agentContext: "shared" } },
      project: { workspace: { adaptiveLayout: false } },
    });
    expect(result.mode).toBe("developer");
    expect(result.workspace.repositoryMode).toBe("multiple");
    expect(result.workspace.agentContext).toBe("shared");
    expect(result.workspace.adaptiveLayout).toBe(false);
  });

  it("does not mutate source layers or defaults", () => {
    const user = { workspace: { repositoryMode: "multiple" } };
    const merged = mergeConfigLayers(DEFAULT_CONFIG, user);
    merged.workspace.repositoryMode = "single";
    expect(user.workspace.repositoryMode).toBe("multiple");
    expect(DEFAULT_CONFIG.workspace.repositoryMode).toBe("single");
  });

  it("rejects unknown keys instead of silently ignoring typos", () => {
    expect(() => resolveConfig({ user: { mode: "developer", permisssions: "wide-open" } }))
      .toThrow("Unknown configuration key: permisssions");
  });

  it("rejects invalid workspace choices", () => {
    const config = mergeConfigLayers(DEFAULT_CONFIG, {
      workspace: { repositoryMode: "automatic" },
    });
    expect(() => validateConfig(config)).toThrow("workspace.repositoryMode");
  });

  it("does not allow prototype-pollution keys", () => {
    const malicious = JSON.parse('{"__proto__":{"polluted":true}}');
    expect(() => mergeConfigLayers(malicious)).toThrow("Unsafe configuration key");
  });

  it("exports only schema-validated configuration", () => {
    const config = resolveConfig({ user: { mode: "developer" } });
    const exported = exportConfigProfile(config);
    expect(JSON.parse(exported)).toEqual(config);
    expect(() => exportConfigProfile({ ...config, apiKey: "secret" }))
      .toThrow("Unknown configuration key: apiKey");
  });

  it("previews imported profile changes without applying them", () => {
    const current = resolveConfig({});
    const imported = resolveConfig({
      user: { mode: "developer", workspace: { repositoryMode: "multiple" } },
    });
    const preview = previewConfigImport(exportConfigProfile(imported), current, "workspace");
    expect(preview.requiresConfirmation).toBe(true);
    expect(preview.scope).toBe("workspace");
    expect(preview.changes).toContainEqual({
      path: "mode",
      from: "standard",
      to: "developer",
    });
    expect(current.mode).toBe("standard");
  });

  it("rejects invalid or unsafe imports before preview", () => {
    const current = resolveConfig({});
    expect(() => previewConfigImport("not json", current)).toThrow("valid JSON");
    expect(() => previewConfigImport(JSON.stringify({ ...current, apiKey: "secret" }), current))
      .toThrow("Unknown configuration key: apiKey");
    expect(() => previewConfigImport(exportConfigProfile(current), current, "global"))
      .toThrow("scope must be user, workspace or project");
    expect(() => previewConfigImport("x".repeat(65 * 1024), current))
      .toThrow("64 KiB");
  });

  it("keeps settings mode separate from permission authority", () => {
    expect(getSettingsProfile("standard").showAdvanced).toBe(false);
    expect(getSettingsProfile("developer").showAdvanced).toBe(true);
    expect(getSettingsProfile("developer").showDiagnostics).toBe(true);
  });
});
