#!/usr/bin/env node

// created with: https://chatgpt.com/c/69638e74-8cf8-832f-a500-b8e989869160

/* src/cli-unpack.ts
 * CLI: bundle -> filesystem
 *
 * Usage:
 *   node dist/cli-unpack.js <bundleFile> <outDir> [--overwrite]
 */

import * as fs from "node:fs/promises";
import { parseBundle, unpackBundleToFs } from "./bundleSpec.js";

function usage(): never {
  console.error("Usage: cli-unbundle <bundleFile> <outDir> [--overwrite]");
  process.exit(2);
}

const bundleFile = process.argv[2];
const outDir = process.argv[3];
const overwrite = process.argv.includes("--overwrite");

if (!bundleFile || !outDir) usage();

const bundleText = await fs.readFile(bundleFile, "utf-8");
const bundle = parseBundle(bundleText, { allowMissingEndBundle: true });

await unpackBundleToFs(bundle, outDir, {
  overwrite,
  verifySha256: true,
  applyMode: true,
  mkdirp: true,
});

console.error(`Unpacked ${bundle.files.length} file(s) to ${outDir}`);
