import { describe, it, expect } from "vitest";
import { parseCompilerErrors } from "./compile.js";

// ---------------------------------------------------------------------------
// parseCompilerErrors – pure function, no cobc needed
// ---------------------------------------------------------------------------

describe("parseCompilerErrors", () => {
  it("parses a basic error line", () => {
    const stderr = "prog.cbl:12: error: undefined data-name 'FOO'";
    const errors = parseCompilerErrors(stderr);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toEqual({
      line: 12,
      message: "undefined data-name 'FOO'",
      severity: "error",
    });
  });

  it("parses a warning line", () => {
    const stderr = "prog.cbl:5: warning: implicit BINARY-CHAR for 'BAR'";
    const errors = parseCompilerErrors(stderr);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toEqual({
      line: 5,
      message: "implicit BINARY-CHAR for 'BAR'",
      severity: "warning",
    });
  });

  it("parses a line:col format with column number", () => {
    const stderr = "prog.cbl:5:10: warning: implicit BINARY-CHAR for 'BAR'";
    const errors = parseCompilerErrors(stderr);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toEqual({
      line: 5,
      column: 10,
      message: "implicit BINARY-CHAR for 'BAR'",
      severity: "warning",
    });
  });

  it("parses multiple errors from multi-line stderr", () => {
    const stderr = [
      "prog.cbl:12: error: undefined data-name 'FOO'",
      "prog.cbl:20: error: syntax error",
      "prog.cbl:3: warning: unused variable 'X'",
    ].join("\n");

    const errors = parseCompilerErrors(stderr);
    expect(errors).toHaveLength(3);
    expect(errors[0].line).toBe(12);
    expect(errors[0].severity).toBe("error");
    expect(errors[1].line).toBe(20);
    expect(errors[2].line).toBe(3);
    expect(errors[2].severity).toBe("warning");
  });

  it("returns an empty array for empty stderr", () => {
    expect(parseCompilerErrors("")).toEqual([]);
  });

  it("ignores lines that do not match the GnuCOBOL format", () => {
    const stderr = [
      "In file included from something",
      "prog.cbl:8: error: bad syntax here",
      "   ^",
    ].join("\n");

    const errors = parseCompilerErrors(stderr);
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(8);
  });

  it("treats 'note' severity as error", () => {
    const stderr = "prog.cbl:1: note: some note message";
    const errors = parseCompilerErrors(stderr);
    expect(errors).toHaveLength(1);
    expect(errors[0].severity).toBe("error");
  });

  it("omits column when not present", () => {
    const stderr = "prog.cbl:7: error: something wrong";
    const errors = parseCompilerErrors(stderr);
    expect(errors[0].column).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// compile() – integration tests (require cobc on PATH)
// ---------------------------------------------------------------------------

// These tests are skipped automatically when cobc is not available, so the
// suite remains green in CI environments that have not installed GnuCOBOL.

import { compile } from "./compile.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

async function cobcAvailable(): Promise<boolean> {
  try {
    await execFileAsync("cobc", ["--version"]);
    return true;
  } catch {
    return false;
  }
}

const VALID_COBOL = `
       IDENTIFICATION DIVISION.
       PROGRAM-ID. HELLO.
       PROCEDURE DIVISION.
           DISPLAY "HELLO WORLD"
           STOP RUN.
`;

const INVALID_COBOL = `
       IDENTIFICATION DIVISION.
       PROGRAM-ID. BAD.
       PROCEDURE DIVISION.
           MOVE UNDEFINED-VAR TO SOME-FIELD
           STOP RUN.
`;

describe.skipIf(!(await cobcAvailable()))("compile() – integration", () => {
  it("compiles valid COBOL and returns a binary path", async () => {
    const result = await compile(VALID_COBOL);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(typeof result.binaryPath).toBe("string");
      expect(result.binaryPath.length).toBeGreaterThan(0);
    }
  });

  it("returns cached binary path on second call (same source)", async () => {
    const r1 = await compile(VALID_COBOL);
    const r2 = await compile(VALID_COBOL);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    if (r1.ok && r2.ok) {
      expect(r1.binaryPath).toBe(r2.binaryPath);
    }
  });

  it("different sources produce different binary paths", async () => {
    const other = VALID_COBOL.replace("HELLO WORLD", "GOODBYE WORLD");
    const r1 = await compile(VALID_COBOL);
    const r2 = await compile(other);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    if (r1.ok && r2.ok) {
      expect(r1.binaryPath).not.toBe(r2.binaryPath);
    }
  });

  it("returns structured errors for invalid COBOL", async () => {
    const result = await compile(INVALID_COBOL);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0].line).toBeGreaterThan(0);
      expect(result.errors[0].severity).toBe("error");
      expect(typeof result.errors[0].message).toBe("string");
    }
  });
});
