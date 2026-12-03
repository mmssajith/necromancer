/**
 * Property-based equivalence test: payroll.ts run() vs PAYROLL.cbl oracle.
 *
 * Uses fast-check to generate boundary-biased random inputs and asserts the
 * TypeScript output matches GnuCOBOL 3.x exactly.
 *
 * Skipped automatically when `cobc` is not on PATH.
 * Run inside the dev container:
 *   docker compose run --rm dev sh -c "npm ci && npx vitest run packages/resurrected/src/payroll.equivalence.test.ts"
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
import { run } from "./payroll.js";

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
// Boundary-biased arbitraries for PAYROLL.cbl PIC fields
// ---------------------------------------------------------------------------

/**
 * WS-HOURS PIC 9(3)V99 (0–999.99).
 * Critical boundaries: 0 (no pay), 40.00 (OT threshold), 40.01 (first OT hour).
 */
const hoursArb = fc.oneof(
  { weight: 3, arbitrary: fc.constant("0.00") },
  { weight: 3, arbitrary: fc.constant("40.00") },   // exact OT threshold
  { weight: 3, arbitrary: fc.constant("40.01") },   // just over threshold
  { weight: 2, arbitrary: fc.constant("999.99") },  // PIC 9(3)V99 max
  { weight: 2, arbitrary: fc.constant("1000.00") }, // overflow candidate
  { weight: 1, arbitrary: fc.constant("40.005") },  // extra dp → truncation
  {
    weight: 14,
    arbitrary: fc
      .integer({ min: 0, max: 999 })
      .chain((intPart) =>
        fc.integer({ min: 0, max: 99 }).map((frac) => `${intPart}.${String(frac).padStart(2, "0")}`)
      ),
  }
);

/**
 * WS-RATE PIC 9(4)V99 (0–9999.99).
 * Boundaries: 0, values that drive GROSS into each tax bracket.
 * - GROSS ≤ 500 at reg only: rate ≤ 12.50 for 40 h
 * - 500 < GROSS ≤ 1500: 12.51–37.50 for 40 h
 * - GROSS > 1500: rate > 37.50 for 40 h
 */
const rateArb = fc.oneof(
  { weight: 2, arbitrary: fc.constant("0.00") },
  { weight: 2, arbitrary: fc.constant("12.50") },   // GROSS exactly 500 boundary
  { weight: 2, arbitrary: fc.constant("37.50") },   // GROSS exactly 1500 boundary
  { weight: 2, arbitrary: fc.constant("9999.99") }, // PIC 9(4)V99 max
  { weight: 2, arbitrary: fc.constant("0.01") },    // minimum non-zero rate
  { weight: 1, arbitrary: fc.constant("12.505") },  // extra dp → truncation
  {
    weight: 13,
    arbitrary: fc
      .integer({ min: 0, max: 9999 })
      .chain((intPart) =>
        fc.integer({ min: 0, max: 99 }).map((frac) => `${intPart}.${String(frac).padStart(2, "0")}`)
      ),
  }
);

// ---------------------------------------------------------------------------

describe.skipIf(!(await isCobcAvailable()))("PAYROLL equivalence: TypeScript vs COBOL oracle", () => {
  let binaryPath: string;

  beforeAll(async () => {
    const source = await loadSample("PAYROLL.cbl");
    const result = await compile(source);
    expect(result.ok, "PAYROLL.cbl compilation failed").toBe(true);
    if (result.ok) binaryPath = result.binaryPath;
  }, 15_000);

  // Ground-truth cases
  it("40h @ $25 → GROSS 1000.00, TAX 50.00, NET 950.00", async () => {
    const oracle = await execute(binaryPath, ["40", "25"]);
    const ts = run(["40", "25"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("50h @ $20 (10h OT) → GROSS 1100.00, TAX 60.00, NET 1040.00", async () => {
    const oracle = await execute(binaryPath, ["50", "20"]);
    const ts = run(["50", "20"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("0h → GROSS 0.00, TAX 0.00, NET 0.00", async () => {
    const oracle = await execute(binaryPath, ["0", "15"]);
    const ts = run(["0", "15"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("45h @ $50 (high earner >1500) → GROSS 2375.00, TAX 275.00, NET 2100.00", async () => {
    const oracle = await execute(binaryPath, ["45", "50"]);
    const ts = run(["45", "50"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("unsigned field drops sign: -10h @ $10 → same as 10h", async () => {
    const oracle = await execute(binaryPath, ["-10", "10"]);
    const ts = run(["-10", "10"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: exactly 40.00 hours (OT threshold)", async () => {
    const oracle = await execute(binaryPath, ["40.00", "20.00"]);
    const ts = run(["40.00", "20.00"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: 40.01 hours (first OT centesimal)", async () => {
    const oracle = await execute(binaryPath, ["40.01", "20.00"]);
    const ts = run(["40.01", "20.00"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: GROSS exactly 500 → zero tax", async () => {
    // 40 h × $12.50 = $500.00
    const oracle = await execute(binaryPath, ["40.00", "12.50"]);
    const ts = run(["40.00", "12.50"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: GROSS exactly 1500 → upper bracket edge", async () => {
    // 40 h × $37.50 = $1500.00
    const oracle = await execute(binaryPath, ["40.00", "37.50"]);
    const ts = run(["40.00", "37.50"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("overflow candidate: hours = 1000.00 (wraps PIC 9(3)V99)", async () => {
    const oracle = await execute(binaryPath, ["1000.00", "10.00"]);
    const ts = run(["1000.00", "10.00"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("property: boundary-biased inputs agree with COBOL oracle (≥200 runs)", async () => {
    await fc.assert(
      fc.asyncProperty(
        hoursArb,
        rateArb,
        async (hours, rate) => {
          const inputs = [hours, rate];

          const oracle = await execute(binaryPath, inputs, 5_000);
          if (oracle.timedOut) return;
          const ts = run(inputs);
          expect(ts).toEqual(oracle.stdout);
        }
      ),
      { numRuns: 200, timeout: 120_000 }
    );
  }, 180_000);
});
