/**
 * Property-based equivalence test: interest.ts run() vs INTEREST.cbl oracle.
 *
 * Uses fast-check to generate boundary-biased random inputs and asserts the
 * TypeScript output matches GnuCOBOL 3.x exactly.
 *
 * Skipped automatically when `cobc` is not on PATH (host machines without GnuCOBOL).
 * Run inside the dev container:
 *   docker compose run --rm dev sh -c "npm ci && npx vitest run packages/resurrected/src/interest.equivalence.test.ts"
 *
 * **Validates: Requirements 4.1, 4.2**
 */

import { describe, it, expect, beforeAll } from "vitest";
import * as fc from "fast-check";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { compile } from "@necromancer/oracle";
import { execute } from "@necromancer/oracle";
import { run } from "./interest.js";
import { NonTerminationError } from "@necromancer/decimal";

const execFileAsync = promisify(execFile);

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const SAMPLES_DIR = join(__dirname, "..", "..", "..", "samples", "cobol");

async function isCobcAvailable(): Promise<boolean> {
  try {
    await execFileAsync("cobc", ["--version"]);
    return true;
  } catch {
    return false;
  }
}

async function loadSample(name: string): Promise<string> {
  return readFile(join(SAMPLES_DIR, name), "utf8");
}

// ---------------------------------------------------------------------------
// Boundary-biased arbitraries for INTEREST.cbl PIC fields
// ---------------------------------------------------------------------------

/**
 * PIC 9(9)V99 principal.  Boundary: 0, max (999999999.99), truncation traps.
 * Produces a string with exactly 2 decimal places.
 */
const principalArb = fc.oneof(
  { weight: 2, arbitrary: fc.constant("0.00") },
  { weight: 2, arbitrary: fc.constant("999999999.99") },   // PIC 9(9)V99 max
  { weight: 2, arbitrary: fc.constant("1000000000.00") },  // overflow candidate (wraps integer digits)
  { weight: 1, arbitrary: fc.constant("1000.009") },       // extra decimal place → truncation trap
  { weight: 1, arbitrary: fc.constant("0.005") },          // rounding edge at tiny values
  {
    weight: 10,
    arbitrary: fc
      .integer({ min: 0, max: 999999999 })
      .chain((intPart) =>
        fc.integer({ min: 0, max: 99 }).map((frac) => `${intPart}.${String(frac).padStart(2, "0")}`)
      ),
  }
);

/**
 * PIC 9(2)V9(4) rate (0–99.9999).
 */
const rateArb = fc.oneof(
  { weight: 2, arbitrary: fc.constant("0.0000") },
  { weight: 2, arbitrary: fc.constant("99.9999") },
  { weight: 2, arbitrary: fc.constant("100.0000") }, // overflow candidate for PIC 9(2)
  { weight: 1, arbitrary: fc.constant("5.0") },      // fewer dp than PIC scale
  { weight: 1, arbitrary: fc.constant("7.50000") },  // more dp than PIC scale (truncation)
  {
    weight: 10,
    arbitrary: fc
      .integer({ min: 0, max: 99 })
      .chain((intPart) =>
        fc.integer({ min: 0, max: 9999 }).map((frac) => `${intPart}.${String(frac).padStart(4, "0")}`)
      ),
  }
);

/**
 * PIC 9(2) years (0–99). Capped at 20 to keep runtime sane and avoid the
 * PIC-wrap hang at years = 99 (wraps to 0, loops forever in COBOL).
 */
const yearsArb = fc.oneof(
  { weight: 3, arbitrary: fc.constant(0) },
  { weight: 3, arbitrary: fc.constant(1) },
  { weight: 2, arbitrary: fc.constant(20) },
  { weight: 1, arbitrary: fc.constant(99) }, // PIC 9(2) max — COBOL hangs, oracle skips timedOut
  { weight: 9, arbitrary: fc.integer({ min: 0, max: 20 }) }
);

// ---------------------------------------------------------------------------

describe.skipIf(!(await isCobcAvailable()))("INTEREST equivalence: TypeScript vs COBOL oracle", () => {
  let binaryPath: string;

  beforeAll(async () => {
    const source = await loadSample("INTEREST.cbl");
    const result = await compile(source);
    expect(result.ok, "INTEREST.cbl compilation failed").toBe(true);
    if (result.ok) binaryPath = result.binaryPath;
  }, 15_000);

  // Known ground-truth cases from NOTES.md
  it("1000 @ 5% for 1 year → BALANCE 1050.00, INTEREST 50.00", async () => {
    const oracle = await execute(binaryPath, ["1000", "5", "1"]);
    const ts = run(["1000", "5", "1"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("truncation trap: 1000.009 principal truncates to 1000.00", async () => {
    const oracle = await execute(binaryPath, ["1000.009", "5", "10"]);
    const ts = run(["1000.009", "5", "10"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("unsigned field drops sign: -1000 principal → same as 1000", async () => {
    const oracle = await execute(binaryPath, ["-1000", "5", "1"]);
    const ts = run(["-1000", "5", "1"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("high-order truncation on input: 1234567890 stores as 234567890.00", async () => {
    const oracle = await execute(binaryPath, ["1234567890", "5", "1"]);
    const ts = run(["1234567890", "5", "1"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("overflow wraps silently: 999999999.99 @ 99.9999 for 98 years", async () => {
    // years=98 to avoid the hang (years=99 loops forever due to PIC 9(2) wrap)
    const oracle = await execute(binaryPath, ["999999999.99", "99.9999", "98"], 10_000);
    const ts = run(["999999999.99", "99.9999", "98"]);
    expect(ts).toEqual(oracle.stdout);
  }, 15_000);

  it("rate=0 → no growth", async () => {
    const oracle = await execute(binaryPath, ["10000", "0", "10"]);
    const ts = run(["10000", "0", "10"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("years=0 → principal unchanged, interest 0", async () => {
    const oracle = await execute(binaryPath, ["5000", "5", "0"]);
    const ts = run(["5000", "5", "0"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("fractional rate rounding: 500 @ 7.5% for 2 years", async () => {
    const oracle = await execute(binaryPath, ["500", "7.5", "2"]);
    const ts = run(["500", "7.5", "2"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: principal = 0", async () => {
    const oracle = await execute(binaryPath, ["0.00", "5.0000", "10"]);
    const ts = run(["0.00", "5.0000", "10"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: principal at PIC 9(9)V99 max", async () => {
    const oracle = await execute(binaryPath, ["999999999.99", "0.0000", "1"]);
    const ts = run(["999999999.99", "0.0000", "1"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: rate at PIC 9(2)V9(4) max", async () => {
    const oracle = await execute(binaryPath, ["1000.00", "99.9999", "1"]);
    const ts = run(["1000.00", "99.9999", "1"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("property: boundary-biased inputs agree with COBOL oracle (≥200 runs)", async () => {
    await fc.assert(
      fc.asyncProperty(
        principalArb,
        rateArb,
        yearsArb,
        async (principal, rate, years) => {
          const inputs = [principal, rate, String(years)];

          const oracle = await execute(binaryPath, inputs, 5_000);
          if (oracle.timedOut) {
            // Legacy hang (years=99 wrap): the TypeScript must model it, not fix it.
            expect(() => run(inputs)).toThrow(NonTerminationError);
            return;
          }
          const ts = run(inputs);
          expect(ts).toEqual(oracle.stdout);
        }
      ),
      { numRuns: 200, timeout: 120_000 }
    );
  }, 180_000);
});
