import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "experiments/**/*.test.ts", "experiments/runner-prototype/runner.test.mjs", "packages/**/*.test.ts"],
    environment: "node",
    coverage: {
      enabled: false,
    },
  },
});
