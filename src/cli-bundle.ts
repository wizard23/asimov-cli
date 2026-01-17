#!/usr/bin/env node

// created with: https://chatgpt.com/c/69638e74-8cf8-832f-a500-b8e989869160

/* src/cli-pack.ts
 * CLI: pack filesystem -> bundle
 *
 * Usage:
 *   node dist/cli-pack.js <rootDir> > bundle.txt
 */

import { packFsToBundle } from "./bundleSpec.js";

function usage(): never {
  console.error("Usage: cli-bundle <rootDir>");
  process.exit(2);
}

const rootDir = process.argv[2];
if (!rootDir) usage();

const bundle = await packFsToBundle(rootDir, {
  newline: "lf",
  root: ".",
  includeSha256: true,
  includeMode: true,
  intent: "Create these files exactly as specified; do not modify content unless instructed.",
  // Example binary rules:
  isBinaryPath: (p) => /\.(png|jpg|jpeg|gif|webp|ico|woff2|ttf|otf|pdf)$/i.test(p),
  contentTypeForPath: (p, isBin) => {
    if (p.endsWith(".ts")) return "text/typescript; charset=utf-8";
    if (p.endsWith(".md")) return "text/markdown; charset=utf-8";
    if (p.endsWith(".json")) return "application/json; charset=utf-8";
    if (isBin && p.endsWith(".png")) return "image/png";
    return undefined;
  },
});

process.stdout.write(bundle);
