import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Point workspace packages at their TypeScript sources so tests never run
// against a stale dist/ build.
const pkg = (name: string): string =>
  fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@necromancer/decimal": pkg("decimal"),
      "@necromancer/oracle": pkg("oracle"),
      "@necromancer/llm": pkg("llm"),
      "@necromancer/ritual": pkg("ritual"),
      "@necromancer/resurrected": pkg("resurrected"),
    },
  },
  test: {
    globals: true,
    environment: "node",
    include: [
      "packages/*/src/**/*.test.ts",
      "apps/*/src/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
    },
  },
});
