import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: {
      index: "src/index.ts",
    },
    format: ["esm"],
    target: "node20",
    dts: true,
    sourcemap: true,
    clean: false,
    outDir: "dist",
  },
  {
    entry: {
      cli: "src/cli/index.ts",
    },
    format: ["esm"],
    target: "node20",
    dts: false,
    sourcemap: true,
    clean: false,
    outDir: "dist",
    banner: {
      js: "#!/usr/bin/env node",
    },
  },
]);
