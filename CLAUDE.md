# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build and Test Commands

```bash
npm run build        # Compile TypeScript to dist/
npm run test         # Run all tests with vitest
npx vitest run <pattern>  # Run a single test file matching pattern
```

## CLI Tools

```bash
# Bundle a directory to stdout
npm run cli:bundle   # Builds and bundles current dir to temp/bundle.txt

# Unbundle to a directory
npm run cli:unbundle       # Extracts temp/bundle.txt to temp/unbundled/
npm run cli:unbundle-force # Same but with --overwrite flag
```

## Architecture

This is a TypeScript CLI tool implementing the **Multi-File Bundle Spec v1** - a deterministic, copy/paste-friendly format for serializing multiple files into a single text bundle.

### Core Module: `src/bundleSpec.ts`

The entire bundle logic lives in one file with three main operations:

- **`parseBundle(text, opts)`** - Parse bundle text into a `Bundle` object with header metadata and file entries
- **`packFsToBundle(rootDir, opts)`** - Walk a directory and serialize all files into bundle format
- **`unpackBundleToFs(bundle, outDir, opts)`** - Write bundle files to the filesystem

Key types: `Bundle`, `BundleHeader`, `FileEntry`, `BundleSpecError`

### Bundle Format

Bundles have a header section followed by file entries:
```
BUNDLE-SPEC: 1
ENCODING: utf-8
NEWLINE: lf
ROOT: .

FILE: path/to/file.ext
MODE: 0644
---BEGIN---
<content>
---END---
END-FILE

END-BUNDLE
```

Binary files use `ENC: base64`. SHA256 checksums are optional but verified on unpack if present.

### CLI Entry Points

- `src/cli-bundle.ts` - Packs current directory, writes to stdout
- `src/cli-unbundle.ts` - Reads bundle file, unpacks to target directory

### Path Safety

All bundle paths must be relative POSIX paths without `..` segments. The `assertSafeBundlePath()` and `bundlePathToFsPath()` functions enforce this to prevent path traversal attacks.
