// created with: https://chatgpt.com/c/69638e74-8cf8-832f-a500-b8e989869160

import { describe, it, expect } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import {
  parseBundle,
  packFsToBundle,
  unpackBundleToFs,
  BundleSpecError,
} from "./bundleSpec.js";

async function mkTempDir(prefix = "bundle-spec-") {
  return await fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function readUtf8(p: string) {
  return await fs.readFile(p, "utf-8");
}

describe("Multi-File Bundle Spec v1", () => {
  it("parses a minimal bundle", () => {
    const txt = [
      "BUNDLE-SPEC: 1",
      "ENCODING: utf-8",
      "NEWLINE: lf",
      "ROOT: .",
      "",
      "FILE: src/main.ts",
      "---BEGIN---",
      "console.log(\"hi\");",
      "---END---",
      "END-FILE",
      "",
      "END-BUNDLE",
      "",
    ].join("\n");

    const b = parseBundle(txt);
    expect(b.files).toHaveLength(1);
    expect(b.files[0]!.filePath).toBe("src/main.ts");
    expect(b.files[0]!.content).toBe("console.log(\"hi\");");
  });

  it("rejects path traversal", () => {
    const txt = [
      "BUNDLE-SPEC: 1",
      "ENCODING: utf-8",
      "NEWLINE: lf",
      "ROOT: .",
      "",
      "FILE: ../evil.txt",
      "---BEGIN---",
      "nope",
      "---END---",
      "END-FILE",
      "END-BUNDLE",
      "",
    ].join("\n");

    expect(() => parseBundle(txt)).toThrow(BundleSpecError);
  });

  it("round-trips pack -> parse -> unpack and preserves content", async () => {
    const root = await mkTempDir();
    await fs.mkdir(path.join(root, "src"), { recursive: true });
    await fs.writeFile(path.join(root, "src", "a.ts"), "export const a = 1;\n", "utf-8");
    await fs.writeFile(path.join(root, "README.md"), "# Hello\n", "utf-8");

    const bundleTxt = await packFsToBundle(root, {
      newline: "lf",
      root: ".",
      includeSha256: true,
      includeMode: false,
      isBinaryPath: () => false,
    });

    const parsed = parseBundle(bundleTxt);

    const out = await mkTempDir();
    await unpackBundleToFs(parsed, out, { overwrite: false, verifySha256: true });

    expect(await readUtf8(path.join(out, "src", "a.ts"))).toBe("export const a = 1;\n");
    expect(await readUtf8(path.join(out, "README.md"))).toBe("# Hello\n");
  });

  it("fails SHA256 mismatch on unpack when provided", async () => {
    const txt = [
      "BUNDLE-SPEC: 1",
      "ENCODING: utf-8",
      "NEWLINE: lf",
      "ROOT: .",
      "",
      "FILE: x.txt",
      "SHA256: " + "0".repeat(64),
      "---BEGIN---",
      "hello",
      "---END---",
      "END-FILE",
      "END-BUNDLE",
      "",
    ].join("\n");

    const parsed = parseBundle(txt);

    const out = await mkTempDir();
    await expect(unpackBundleToFs(parsed, out, { verifySha256: true })).rejects.toThrow(/SHA256 mismatch/);
  });
});
