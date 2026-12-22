import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  getSettingsProfile,
  mergeConfigLayers,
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

  it("keeps settings mode separate from permission authority", () => {
    expect(getSettingsProfile("standard").showAdvanced).toBe(false);
    expect(getSettingsProfile("developer").showAdvanced).toBe(true);
    expect(getSettingsProfile("developer").showDiagnostics).toBe(true);
  });
});
