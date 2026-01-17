// created with: https://chatgpt.com/c/69638e74-8cf8-832f-a500-b8e989869160

/* src/bundleSpec.ts
 * Multi-File Bundle Spec v1 reference implementation
 * - parse/validate bundles
 * - unpack bundle -> filesystem
 * - pack filesystem -> bundle
 */

import * as fs from "node:fs/promises";
import * as fssync from "node:fs";
import * as path from "node:path";
import * as crypto from "node:crypto";

export type NewlineKind = "lf" | "crlf";

export interface BundleHeader {
  specVersion: 1;
  encoding: string; // informational; we treat as utf-8 for text IO
  newline: NewlineKind;
  root: string;
  intent?: string;
  extra: Record<string, string>;
}

export interface FileEntry {
  filePath: string;              // relative, posix-style in bundle
  type?: string;                 // optional
  mode?: number;                 // optional; default 0o644 for files
  sha256?: string;               // optional hex lowercase
  enc?: "base64";                // optional
  content: string;               // verbatim between BEGIN/END (for base64 too)
}

export interface Bundle {
  header: BundleHeader;
  files: FileEntry[];
  hasEndBundle: boolean;
}

export interface ValidationIssue {
  kind: "error" | "warning";
  message: string;
  at?: { line?: number; file?: string };
}

export class BundleSpecError extends Error {
  public readonly issues: ValidationIssue[];
  constructor(message: string, issues: ValidationIssue[] = []) {
    super(message);
    this.name = "BundleSpecError";
    this.issues = issues;
  }
}

export interface ParseOptions {
  allowMissingEndBundle?: boolean; // default true
  allowDuplicateFiles?: boolean;   // default false
  allowUnknownHeaderFields?: boolean; // default true
}

export interface UnpackOptions {
  /**
   * If true, will overwrite existing files.
   * If false, will throw if a target file exists.
   */
  overwrite?: boolean;

  /** Verify SHA256 if present on entries */
  verifySha256?: boolean;

  /** Apply file mode on POSIX (ignored on Windows) */
  applyMode?: boolean;

  /** If true, create directories as needed (default true) */
  mkdirp?: boolean;
}

export interface PackOptions {
  newline?: NewlineKind;         // default lf
  root?: string;                 // default "."
  encoding?: string;             // default "utf-8"
  intent?: string;               // optional
  defaultMode?: number;          // default 0o644

  /**
   * Which files are treated as binary and embedded as base64.
   * If omitted, binary detection is heuristic (contains NUL in first chunk).
   */
  isBinaryPath?: (relPosixPath: string) => boolean;

  /** Include TYPE lines if provided by this function */
  contentTypeForPath?: (relPosixPath: string, isBinary: boolean) => string | undefined;

  /** Include SHA256 for each file */
  includeSha256?: boolean;

  /** Include MODE line from fs stat (POSIX) */
  includeMode?: boolean;
}

const BEGIN_MARK = "---BEGIN---";
const END_MARK = "---END---";
const END_FILE = "END-FILE";
const END_BUNDLE = "END-BUNDLE";

function normalizeNewlines(input: string): { text: string; newline: NewlineKind } {
  // Detect: if any \r\n then crlf else lf
  const newline: NewlineKind = input.includes("\r\n") ? "crlf" : "lf";
  const text = input.replace(/\r\n/g, "\n");
  return { text, newline };
}

function toBundleNewlines(textLf: string, newline: NewlineKind): string {
  return newline === "crlf" ? textLf.replace(/\n/g, "\r\n") : textLf;
}

export function assertSafeBundlePath(relPosixPath: string): void {
  // Bundle paths must be relative POSIX with / separators, no .., no leading /, no backslashes
  if (!relPosixPath || relPosixPath.trim() === "") throw new BundleSpecError("Empty FILE path");
  if (relPosixPath.includes("\\")) throw new BundleSpecError(`Invalid path: backslash not allowed: ${relPosixPath}`);
  if (relPosixPath.startsWith("/")) throw new BundleSpecError(`Invalid path: must be relative: ${relPosixPath}`);
  if (relPosixPath.includes("\0")) throw new BundleSpecError(`Invalid path: NUL not allowed: ${relPosixPath}`);

  const parts = relPosixPath.split("/");
  for (const p of parts) {
    if (p === "" || p === ".") {
      throw new BundleSpecError(`Invalid path segment "${p}" in: ${relPosixPath}`);
    }
    if (p === "..") throw new BundleSpecError(`Invalid path: ".." not allowed: ${relPosixPath}`);
  }
}

export function bundlePathToFsPath(rootDir: string, relPosixPath: string): string {
  assertSafeBundlePath(relPosixPath);
  const fsPath = path.join(rootDir, ...relPosixPath.split("/"));
  const resolvedRoot = path.resolve(rootDir);
  const resolvedFile = path.resolve(fsPath);
  if (!resolvedFile.startsWith(resolvedRoot + path.sep) && resolvedFile !== resolvedRoot) {
    // Prevent path traversal (belt-and-suspenders)
    throw new BundleSpecError(`Path escapes root: ${relPosixPath}`);
  }
  return fsPath;
}

function parseMode(str: string): number {
  if (!/^[0-7]{4}$/.test(str)) throw new BundleSpecError(`Invalid MODE: ${str}`);
  return parseInt(str, 8);
}

function sha256HexOfBuffer(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256HexOfStringUtf8(s: string): string {
  return crypto.createHash("sha256").update(Buffer.from(s, "utf-8")).digest("hex");
}

export function parseBundle(bundleText: string, opts: ParseOptions = {}): Bundle {
  const issues: ValidationIssue[] = [];

  const { text: textLf, newline: detectedNl } = normalizeNewlines(bundleText);
  const lines = textLf.split("\n");

  let i = 0;

  // Header: read until first FILE:
  const headerFields: Record<string, string> = {};
  while (i < lines.length && !lines[i]!.startsWith("FILE:")) {
    const line = lines[i]!.trimEnd();
    i++;

    if (line === "") continue;

    const m = /^([A-Z0-9-]+):\s*(.*)$/.exec(line);
    if (!m) {
      issues.push({ kind: "error", message: `Invalid header line: ${line}`, at: { line: i } });
      continue;
    }
    const key = m[1]!;
    const val = m[2] ?? "";
    headerFields[key] = val;
  }

  const spec = headerFields["BUNDLE-SPEC"];
  if (spec !== "1") {
    issues.push({ kind: "error", message: `BUNDLE-SPEC must be 1 (got ${spec ?? "missing"})` });
  }

  const encoding = headerFields["ENCODING"] ?? "utf-8";
  const newline = (headerFields["NEWLINE"] as NewlineKind) ?? detectedNl;
  if (newline !== "lf" && newline !== "crlf") {
    issues.push({ kind: "error", message: `NEWLINE must be lf or crlf (got ${headerFields["NEWLINE"] ?? "missing"})` });
  }
  const root = headerFields["ROOT"] ?? ".";
  const intent = headerFields["INTENT"];

  const knownHeaderKeys = new Set(["BUNDLE-SPEC", "ENCODING", "NEWLINE", "ROOT", "INTENT"]);
  const extra: Record<string, string> = {};
  for (const [k, v] of Object.entries(headerFields)) {
    if (!knownHeaderKeys.has(k)) extra[k] = v;
  }
  if (!opts.allowUnknownHeaderFields && Object.keys(extra).length > 0) {
    issues.push({ kind: "error", message: `Unknown header fields: ${Object.keys(extra).join(", ")}` });
  }

  const files: FileEntry[] = [];
  const seen = new Set<string>();
  let hasEndBundle = false;

  while (i < lines.length) {
    const line = lines[i]!.trimEnd();

    if (line === END_BUNDLE) {
      hasEndBundle = true;
      i++;
      // ignore trailing whitespace-only lines
      break;
    }

    if (line === "") {
      i++;
      continue;
    }

    if (!line.startsWith("FILE:")) {
      issues.push({ kind: "error", message: `Expected "FILE:" or "${END_BUNDLE}", got: ${line}`, at: { line: i + 1 } });
      i++;
      continue;
    }

    const filePath = line.slice("FILE:".length).trim();
    try {
      assertSafeBundlePath(filePath);
    } catch (e) {
      issues.push({
        kind: "error",
        message: e instanceof Error ? e.message : String(e),
        at: { line: i + 1, file: filePath },
      });
    }

    if (!opts.allowDuplicateFiles) {
      if (seen.has(filePath)) {
        issues.push({ kind: "error", message: `Duplicate FILE entry: ${filePath}`, at: { line: i + 1, file: filePath } });
      }
      seen.add(filePath);
    }

    i++;

    const meta: Record<string, string> = {};
    while (i < lines.length) {
      const l = lines[i]!.trimEnd();
      if (l === BEGIN_MARK) break;
      if (l === "") {
        // allow blank meta lines (but not recommended)
        i++;
        continue;
      }
      const m = /^([A-Z0-9-]+):\s*(.*)$/.exec(l);
      if (!m) {
        issues.push({ kind: "error", message: `Invalid metadata line: ${l}`, at: { line: i + 1, file: filePath } });
        i++;
        continue;
      }
      meta[m[1]!] = m[2] ?? "";
      i++;
    }

    if (i >= lines.length || lines[i]!.trimEnd() !== BEGIN_MARK) {
      issues.push({ kind: "error", message: `Missing ${BEGIN_MARK} for file ${filePath}`, at: { line: i + 1, file: filePath } });
      break;
    }
    i++; // consume BEGIN

    // Read content until END_MARK (verbatim, including blank lines)
    const contentLines: string[] = [];
    while (i < lines.length && lines[i]!.trimEnd() !== END_MARK) {
      contentLines.push(lines[i]!); // already LF-normalized
      i++;
    }
    if (i >= lines.length) {
      issues.push({ kind: "error", message: `Missing ${END_MARK} for file ${filePath}`, at: { file: filePath } });
      break;
    }
    i++; // consume END_MARK

    // Next must be END-FILE
    if (i >= lines.length || lines[i]!.trimEnd() !== END_FILE) {
      issues.push({ kind: "error", message: `Missing ${END_FILE} after ${filePath}`, at: { line: i + 1, file: filePath } });
      // attempt to continue
    } else {
      i++; // consume END-FILE
    }

    // content is joined with "\n" exactly (since we normalized)
    const content = contentLines.join("\n");

    // Parse known meta
    let mode: number | undefined;
    if (meta["MODE"]) {
      try {
        mode = parseMode(meta["MODE"]);
      } catch (e) {
        issues.push({ kind: "error", message: (e as Error).message, at: { file: filePath } });
      }
    }

    const encRaw = meta["ENC"];
    const enc = encRaw ? (encRaw === "base64" ? "base64" : undefined) : undefined;
    if (encRaw && encRaw !== "base64") {
      issues.push({ kind: "error", message: `Unsupported ENC: ${encRaw} (only base64 allowed)`, at: { file: filePath } });
    }

    const sha256 = meta["SHA256"] ? meta["SHA256"].trim().toLowerCase() : undefined;
    if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) {
      issues.push({ kind: "error", message: `Invalid SHA256 (must be 64 hex chars): ${meta["SHA256"]}`, at: { file: filePath } });
    }

    const entry: FileEntry = {
      filePath,
      content,
      ...(meta["TYPE"] !== undefined && { type: meta["TYPE"] }),
      ...(mode !== undefined && { mode }),
      ...(sha256 !== undefined && { sha256 }),
      ...(enc !== undefined && { enc }),
    };
    files.push(entry);
  }

  if (!hasEndBundle && !opts.allowMissingEndBundle) {
    issues.push({ kind: "error", message: `Missing ${END_BUNDLE} footer` });
  }

  const fatal = issues.filter((x) => x.kind === "error");
  if (fatal.length > 0) {
    throw new BundleSpecError("Bundle parse/validation failed", issues);
  }

  return {
    header: {
      specVersion: 1,
      encoding,
      newline: newline === "crlf" ? "crlf" : "lf",
      root,
      extra,
      ...(intent !== undefined && { intent }),
    },
    files,
    hasEndBundle,
  };
}

export function validateBundle(bundle: Bundle): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (bundle.header.specVersion !== 1) {
    issues.push({ kind: "error", message: `Unsupported specVersion: ${bundle.header.specVersion}` });
  }
  if (bundle.header.newline !== "lf" && bundle.header.newline !== "crlf") {
    issues.push({ kind: "error", message: `Invalid newline: ${bundle.header.newline}` });
  }

  const seen = new Set<string>();
  for (const f of bundle.files) {
    try {
      assertSafeBundlePath(f.filePath);
    } catch (e) {
      issues.push({ kind: "error", message: (e as Error).message, at: { file: f.filePath } });
    }
    if (seen.has(f.filePath)) issues.push({ kind: "error", message: `Duplicate filePath: ${f.filePath}` });
    seen.add(f.filePath);

    if (f.mode !== undefined && (f.mode < 0 || f.mode > 0o7777)) {
      issues.push({ kind: "error", message: `Invalid mode range: ${f.mode.toString(8)}`, at: { file: f.filePath } });
    }
    if (f.enc && f.enc !== "base64") {
      issues.push({ kind: "error", message: `Unsupported enc: ${String(f.enc)}`, at: { file: f.filePath } });
    }
    if (f.sha256 && !/^[0-9a-f]{64}$/.test(f.sha256)) {
      issues.push({ kind: "error", message: `Invalid sha256: ${f.sha256}`, at: { file: f.filePath } });
    }
  }
  return issues;
}

export async function unpackBundleToFs(
  bundle: Bundle,
  outRootDir: string,
  opts: UnpackOptions = {},
): Promise<void> {
  const overwrite = opts.overwrite ?? false;
  const verifySha256 = opts.verifySha256 ?? true;
  const applyMode = opts.applyMode ?? true;
  const mkdirp = opts.mkdirp ?? true;

  for (const entry of bundle.files) {
    const targetPath = bundlePathToFsPath(outRootDir, entry.filePath);
    const targetDir = path.dirname(targetPath);

    if (mkdirp) await fs.mkdir(targetDir, { recursive: true });

    if (!overwrite) {
      try {
        await fs.access(targetPath);
        throw new BundleSpecError(`Refusing to overwrite existing file: ${entry.filePath}`);
      } catch {
        // doesn't exist -> ok
      }
    }

    let buf: Buffer;
    if (entry.enc === "base64") {
      // Base64 content may contain newlines; Buffer.from handles that.
      buf = Buffer.from(entry.content, "base64");
      if (verifySha256 && entry.sha256) {
        const got = sha256HexOfBuffer(buf);
        if (got !== entry.sha256) {
          throw new BundleSpecError(`SHA256 mismatch for ${entry.filePath}: expected ${entry.sha256}, got ${got}`);
        }
      }
      await fs.writeFile(targetPath, buf);
    } else {
      // Text content (UTF-8). Bundle content is LF-normalized.
      // We write using \n; callers can decide line endings policy outside this spec.
      if (verifySha256 && entry.sha256) {
        const got = sha256HexOfStringUtf8(entry.content);
        if (got !== entry.sha256) {
          throw new BundleSpecError(`SHA256 mismatch for ${entry.filePath}: expected ${entry.sha256}, got ${got}`);
        }
      }
      await fs.writeFile(targetPath, entry.content, { encoding: "utf-8" });
    }

    if (applyMode && entry.mode !== undefined && process.platform !== "win32") {
      try {
        await fs.chmod(targetPath, entry.mode);
      } catch {
        // Non-fatal: ignore chmod failures
      }
    }
  }
}

async function walkFiles(rootDir: string): Promise<string[]> {
  const out: string[] = [];

  async function rec(cur: string) {
    const entries = await fs.readdir(cur, { withFileTypes: true });
    for (const e of entries) {
      const abs = path.join(cur, e.name);
      if (e.isDirectory()) {
        await rec(abs);
      } else if (e.isFile()) {
        out.push(abs);
      }
    }
  }

  await rec(rootDir);
  return out;
}

function toPosixRel(rootDir: string, absPath: string): string {
  const rel = path.relative(rootDir, absPath);
  const parts = rel.split(path.sep).filter(Boolean);
  return parts.join("/");
}

async function looksBinary(absPath: string): Promise<boolean> {
  // Heuristic: if first chunk contains NUL -> binary
  const fd = await fs.open(absPath, "r");
  try {
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await fd.read(buf, 0, buf.length, 0);
    for (let i = 0; i < bytesRead; i++) {
      if (buf[i] === 0) return true;
    }
    return false;
  } finally {
    await fd.close();
  }
}

export async function packFsToBundle(rootDir: string, opts: PackOptions = {}): Promise<string> {
  const newline: NewlineKind = opts.newline ?? "lf";
  const root = opts.root ?? ".";
  const encoding = opts.encoding ?? "utf-8";
  const intent = opts.intent;
  const defaultMode = opts.defaultMode ?? 0o644;

  const absRoot = path.resolve(rootDir);
  if (!fssync.existsSync(absRoot)) throw new BundleSpecError(`Root directory does not exist: ${absRoot}`);

  const absFiles = await walkFiles(absRoot);

  const lines: string[] = [];
  lines.push(`BUNDLE-SPEC: 1`);
  lines.push(`ENCODING: ${encoding}`);
  lines.push(`NEWLINE: ${newline}`);
  lines.push(`ROOT: ${root}`);
  if (intent) lines.push(`INTENT: ${intent}`);
  lines.push(""); // spacer

  // Deterministic ordering
  absFiles.sort((a, b) => toPosixRel(absRoot, a).localeCompare(toPosixRel(absRoot, b)));

  for (const abs of absFiles) {
    const relPosix = toPosixRel(absRoot, abs);
    assertSafeBundlePath(relPosix);

    const stat = await fs.stat(abs);

    const isBinary = opts.isBinaryPath
      ? opts.isBinaryPath(relPosix)
      : await looksBinary(abs);

    const mode = (opts.includeMode && process.platform !== "win32")
      ? (stat.mode & 0o7777)
      : undefined;

    const type = opts.contentTypeForPath?.(relPosix, isBinary);

    lines.push(`FILE: ${relPosix}`);
    if (type) lines.push(`TYPE: ${type}`);
    lines.push(`MODE: ${mode !== undefined ? mode.toString(8).padStart(4, "0") : defaultMode.toString(8).padStart(4, "0")}`);

    let content: string;
    let enc: "base64" | undefined;

    if (isBinary) {
      const buf = await fs.readFile(abs);
      content = buf.toString("base64");
      enc = "base64";
      lines.push(`ENC: base64`);
      if (opts.includeSha256) lines.push(`SHA256: ${sha256HexOfBuffer(buf)}`);
    } else {
      const txt = await fs.readFile(abs, "utf-8");
      const { text } = normalizeNewlines(txt); // normalize to LF for bundle
      content = text;
      if (opts.includeSha256) lines.push(`SHA256: ${sha256HexOfStringUtf8(content)}`);
    }

    lines.push(BEGIN_MARK);
    // content verbatim; can be empty
    if (content.length > 0) lines.push(content);
    lines.push(END_MARK);
    lines.push(END_FILE);
    lines.push(""); // spacer between files
  }

  lines.push(END_BUNDLE);

  // Compose using LF internal; then convert to requested newline
  const outLf = lines.join("\n");
  return toBundleNewlines(outLf, newline);
}
