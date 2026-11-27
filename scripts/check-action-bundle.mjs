import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildActionBundle } from "./build-action.mjs";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const committedPath = resolve(rootDir, "dist/action/index.cjs");
const tempDir = await mkdtemp(join(tmpdir(), "perfgate-action-check-"));
const freshPath = join(tempDir, "index.cjs");

try {
  await buildActionBundle(freshPath);
  const [committed, fresh] = await Promise.all([
    readFile(committedPath, "utf8").catch(() => null),
    readFile(freshPath, "utf8"),
  ]);

  if (committed === null) {
    console.error("Missing dist/action/index.cjs. Run `npm run build:action` and commit it.");
    process.exit(1);
  }

  if (committed !== fresh) {
    console.error("dist/action/index.cjs is out of date. Run `npm run build:action` and commit the updated bundle.");
    process.exit(1);
  }

  console.log("Action bundle dist/action/index.cjs is up to date.");
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
