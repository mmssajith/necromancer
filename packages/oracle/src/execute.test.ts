import { describe, it, expect } from "vitest";
import { execute } from "./execute.js";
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

// ---------------------------------------------------------------------------
// COBOL sources used by integration tests
// ---------------------------------------------------------------------------

/** Echoes each ACCEPT line back via DISPLAY */
const ECHO_COBOL = `
       IDENTIFICATION DIVISION.
       PROGRAM-ID. ECHO.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01 WS-LINE PIC X(80).
       PROCEDURE DIVISION.
           ACCEPT WS-LINE
           DISPLAY WS-LINE
           STOP RUN.
`;

/** Reads two numbers, displays their sum */
const ADD_COBOL = `
       IDENTIFICATION DIVISION.
       PROGRAM-ID. ADDER.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01 WS-A PIC 9(5).
       01 WS-B PIC 9(5).
       01 WS-SUM PIC 9(6).
       PROCEDURE DIVISION.
           ACCEPT WS-A
           ACCEPT WS-B
           COMPUTE WS-SUM = WS-A + WS-B
           DISPLAY WS-SUM
           STOP RUN.
`;

/** Loops forever — used to test timeout */
const INFINITE_COBOL = `
       IDENTIFICATION DIVISION.
       PROGRAM-ID. INF.
       PROCEDURE DIVISION.
           PERFORM FOREVER
               CONTINUE
           END-PERFORM
           STOP RUN.
`;

/** Writes more than 64 KB of output */
const BIG_OUTPUT_COBOL = `
       IDENTIFICATION DIVISION.
       PROGRAM-ID. BIGOUT.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01 WS-I PIC 9(5).
       01 WS-LINE PIC X(80) VALUE
           "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".
       PROCEDURE DIVISION.
           PERFORM VARYING WS-I FROM 1 BY 1 UNTIL WS-I > 1500
               DISPLAY WS-LINE
           END-PERFORM
           STOP RUN.
`;

describe.skipIf(!(await cobcAvailable()))("execute() – integration", () => {
  it("runs a binary, feeds stdin, and returns stdout lines", async () => {
    const cr = await compile(ECHO_COBOL);
    expect(cr.ok).toBe(true);
    if (!cr.ok) return;

    const result = await execute(cr.binaryPath, ["hello world"]);
    expect(result.timedOut).toBe(false);
    expect(result.exitCode).toBe(0);
    // COBOL DISPLAY pads with spaces to the PIC width; just check the content
    expect(result.stdout).toHaveLength(1);
    expect(result.stdout[0]?.trimEnd()).toBe("hello world");
  });

  it("joins multiple stdin lines with newline", async () => {
    const cr = await compile(ADD_COBOL);
    expect(cr.ok).toBe(true);
    if (!cr.ok) return;

    // COBOL reads two ACCEPTs from two lines
    const result = await execute(cr.binaryPath, ["00003", "00004"]);
    expect(result.timedOut).toBe(false);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toHaveLength(1);
    expect(result.stdout[0]?.trimEnd()).toBe("000007");
  });

  it("times out and sets timedOut=true when binary runs too long", async () => {
    const cr = await compile(INFINITE_COBOL);
    expect(cr.ok).toBe(true);
    if (!cr.ok) return;

    const result = await execute(cr.binaryPath, [], 300);
    expect(result.timedOut).toBe(true);
  }, 5000);

  it("caps stdout at 64 KB and does not return more", async () => {
    const cr = await compile(BIG_OUTPUT_COBOL);
    expect(cr.ok).toBe(true);
    if (!cr.ok) return;

    const result = await execute(cr.binaryPath, []);
    expect(result.timedOut).toBe(false);

    const totalBytes = result.stdout.join("\n").length;
    // The raw collected bytes must not exceed 64 KB
    expect(totalBytes).toBeLessThanOrEqual(65_536 + 100); // small slack for newlines
    // Must have collected something
    expect(result.stdout.length).toBeGreaterThan(0);
  }, 10000);

  it("trims trailing empty lines from stdout", async () => {
    const cr = await compile(ECHO_COBOL);
    expect(cr.ok).toBe(true);
    if (!cr.ok) return;

    const result = await execute(cr.binaryPath, ["test"]);
    // No trailing empty strings
    if (result.stdout.length > 0) {
      expect(result.stdout[result.stdout.length - 1]?.trim()).not.toBe("");
    }
  });
});
