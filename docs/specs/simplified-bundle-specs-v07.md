# Multi-File Bundle Spec v1

## Purpose

This specification defines a **deterministic, text-based bundle format** for representing multiple files in a single document.

It is designed to be:

* **Unambiguous** and machine-parseable
* **Copy/paste friendly**
* **Robust for automation and AI-generated output**
* **Byte-for-byte reproducible**

Anything not required to reliably recreate files exactly as specified is intentionally excluded.

---

## Goals

* **Deterministic**: no guessing, no implicit behavior
* **Exactness**: file contents are recreated byte-for-byte
* **Simplicity**: trivial to parse with a small script
* **Stability**: resistant to whitespace, formatting, or newline errors

---

## 1. Bundle-Level Requirements

### 1.1 Encoding and Newlines

* The bundle text **must be UTF-8 encoded**.
* The bundle **must use LF (`\n`) newlines**.
* Parsers **must not trim, normalize, or rewrite whitespace** anywhere in file content.

### 1.2 Paths

### 1.3 Root Directory (`ROOT`)

**ROOT semantics**:

* `ROOT` may be any relative path
* `ROOT` **must not** contain `..`
* When extracting a bundle, all `FILE:` paths are resolved **relative to `ROOT`**

For each `FILE:` entry, the path must:

* be **relative**
* use `/` as separator
* **not** start with `/`
* **not** contain `..`

---

## 2. Header (Required)

At the very top of the bundle:

```
BUNDLE-SPEC: 1
ENCODING: utf-8
NEWLINE: lf
ROOT: <path>
```

Rules:

* `BUNDLE-SPEC` **must** be `1`
* `ENCODING` is informational (recommend `utf-8`)
* `NEWLINE` is informational (recommend `lf`)
* `ROOT` declares the extraction root directory (see §1.3)

Optional (recommended for automated handoff):

```
INTENT: Create these files exactly as specified; do not modify content unless instructed.
```

After the header, there **must be exactly one blank line**.

---

## 3. File Entries

Each file entry starts with `FILE:` and ends with `END-FILE`.

```
FILE: path/relative/to/root.ext
TYPE: text/plain; charset=utf-8
MODE: 0644
SHA256: <optional>
---BEGIN---
<file content exactly as-is>
---END---
END-FILE
```

---

## 4. Minimal Form

For compact bundles, metadata may be omitted:

```
FILE: src/main.ts
---BEGIN---
console.log("hi");
---END---
END-FILE
```

Defaults when omitted:

* `TYPE`: `text/plain; charset=utf-8`
* `MODE`: `0644`

---

## 5. Content Semantics (Normative)

* Content between `---BEGIN---` and `---END---` is **verbatim**.
* Parsers **must not** trim, normalize, or reinterpret content.
* Empty files are allowed (`---BEGIN---` immediately followed by `---END---`).

---

## 6. Encoded / Binary Content

Binary content may be embedded using base64 encoding.

```
FILE: assets/logo.png
TYPE: image/png
MODE: 0644
ENC: base64
SHA256: <optional>
---BEGIN---
<base64 data>
---END---
END-FILE
```

Rules:

* `ENC` specifies the content encoding
* If `ENC: base64` is present, the content **must be valid base64**
* If `ENC` is absent, content is treated as plain text

---

## 7. SHA256 Semantics (Normative)

When a `SHA256:` field is present, it **must** be interpreted as follows:

* The hash is computed over the **exact UTF-8 bytes of the file content region**.
* The file content region consists only of the bytes between:

  * the newline following `---BEGIN---`
  * and the newline preceding `---END---`
* The following **must not** be included in the hash:

  * `---BEGIN---`
  * `---END---`
  * `END-FILE`
  * any metadata lines (`FILE:`, `TYPE:`, `MODE:`, `ENC:`; see §6)
* If the content ends with a trailing newline, that newline **is part of the content** and **must be included** in the hash.

If the computed hash does not match `SHA256`, the bundle **must be rejected**.

---

<!-- merged into §6 -->

Binary content may be embedded using base64 encoding.

```
FILE: assets/logo.png
TYPE: image/png
MODE: 0644
ENC: base64
SHA256: <optional>
---BEGIN---
<base64 data>
---END---
END-FILE
```

Rules:

* If `ENC: base64` is present, the content **must be valid base64**.
* If `ENC` is absent, content is treated as plain text.
* If `SHA256` is present together with `ENC: base64`, the hash is computed over the **decoded binary bytes**.

---

## 8. Footer

The bundle **must end with**:

```
END-BUNDLE
```

Followed by a final LF newline.

---

## 9. Parsing Algorithm (Normative)

A conforming parser must:

1. Read and validate the header.
2. For each file entry:

   * read `FILE:`
   * read metadata lines until `---BEGIN---`
   * read content verbatim until `---END---`
   * require the next line to be `END-FILE`
   * if `SHA256` is present, compute and validate it according to §6
3. Stop parsing at `END-BUNDLE`. `END-BUNDLE` **must** appear after the final `END-FILE`, and no further content is permitted.

Validation failures **must abort parsing**.

---

## 10. Minimal Example

The following is a complete, valid bundle containing a single text file.

```
BUNDLE-SPEC: 1
ENCODING: utf-8
NEWLINE: lf
ROOT: .

FILE: hello.txt
SHA256: 03ba204e50d126e4674c005e04d82e84c21366780af1f43bd54a37816b6ab340
MODE: 0644
---BEGIN---
hello
---END---
END-FILE

END-BUNDLE
```

Notes:

* The file content is exactly `hello\n` (including the trailing newline).
* The trailing newline is part of the file content and is included in the SHA256.
* All newlines in the bundle itself are LF (`\n`).

---

## 11. Safe Emission Rules

When generating bundles:

* Use **LF** newlines
* Emit file contents exactly once
* If including `SHA256`, compute it over **exactly the bytes emitted** between markers
* Never modify content after hashing
