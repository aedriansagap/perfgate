import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outFile = resolve(rootDir, "dist/action/index.cjs");

export async function buildActionBundle(targetFile = outFile) {
  await mkdir(dirname(targetFile), { recursive: true });
  await build({
    entryPoints: [resolve(rootDir, "src/action/index.ts")],
    outfile: targetFile,
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    minify: true,
    legalComments: "none",
    logLevel: "warning",
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildActionBundle();
  console.log("Built GitHub Action bundle: dist/action/index.cjs");
}
