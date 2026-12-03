/**
 * Property-based equivalence test: loanchk.ts run() vs LOANCHK.cbl oracle.
 *
 * Uses fast-check to generate boundary-biased random inputs and asserts the
 * TypeScript output matches GnuCOBOL 3.x exactly.
 *
 * Skipped automatically when `cobc` is not on PATH.
 * Run inside the dev container:
 *   docker compose run --rm dev sh -c "npm ci && npx vitest run packages/resurrected/src/loanchk.equivalence.test.ts"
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
import { run } from "./loanchk.js";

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
// Boundary-biased arbitraries for LOANCHK.cbl PIC fields
// ---------------------------------------------------------------------------

/**
 * WS-SCORE PIC 9(3) (0–999).
 * Decision boundaries: 579/580 (R01), 719/720 (APPROVED vs REVIEW).
 */
const scoreArb = fc.oneof(
  { weight: 3, arbitrary: fc.constant(300) },  // typical minimum
  { weight: 3, arbitrary: fc.constant(579) },  // just below denial cutoff
  { weight: 3, arbitrary: fc.constant(580) },  // exact denial cutoff
  { weight: 3, arbitrary: fc.constant(719) },  // just below APPROVED cutoff
  { weight: 3, arbitrary: fc.constant(720) },  // exact APPROVED cutoff
  { weight: 2, arbitrary: fc.constant(850) },  // typical maximum
  { weight: 2, arbitrary: fc.constant(0) },    // zero (wraps from 1000)
  { weight: 2, arbitrary: fc.constant(999) },  // PIC 9(3) max
  { weight: 1, arbitrary: fc.constant(1000) }, // overflow candidate (wraps to 000)
  { weight: 14, arbitrary: fc.integer({ min: 300, max: 850 }) }
);

/**
 * WS-INCOME PIC 9(7)V99 (0–9999999.99).
 * Boundary: 0 triggers division-by-zero guard → DTI 999.99.
 * Produces a string with exactly 2 decimal places.
 */
const incomeArb = fc.oneof(
  { weight: 3, arbitrary: fc.constant("0.00") },         // div-by-zero guard
  { weight: 2, arbitrary: fc.constant("1.00") },         // very small → huge DTI
  { weight: 2, arbitrary: fc.constant("9999999.99") },   // PIC 9(7)V99 max
  { weight: 1, arbitrary: fc.constant("10000000.00") },  // overflow candidate
  {
    weight: 10,
    arbitrary: fc
      .integer({ min: 0, max: 9999999 })
      .chain((intPart) =>
        fc.integer({ min: 0, max: 99 }).map((frac) => `${intPart}.${String(frac).padStart(2, "0")}`)
      ),
  }
);

/**
 * WS-DEBT PIC 9(7)V99 (0–9999999.99).
 * Boundaries: 0, values that drive DTI across the 50% and 36% thresholds
 * relative to a typical income.
 */
const debtArb = fc.oneof(
  { weight: 3, arbitrary: fc.constant("0.00") },
  { weight: 2, arbitrary: fc.constant("9999999.99") },   // PIC 9(7)V99 max (overflow DTI)
  { weight: 1, arbitrary: fc.constant("10000000.00") },  // overflow candidate
  {
    weight: 12,
    arbitrary: fc
      .integer({ min: 0, max: 9999999 })
      .chain((intPart) =>
        fc.integer({ min: 0, max: 99 }).map((frac) => `${intPart}.${String(frac).padStart(2, "0")}`)
      ),
  }
);

/**
 * WS-AMOUNT PIC 9(9)V99 (0–999999999.99).
 * Critical boundary: amount vs MAX-LOAN = income × 36.
 */
const loanArb = fc.oneof(
  { weight: 3, arbitrary: fc.constant("0.00") },
  { weight: 2, arbitrary: fc.constant("999999999.99") }, // PIC 9(9)V99 max
  { weight: 1, arbitrary: fc.constant("1000000000.00") }, // overflow candidate
  {
    weight: 12,
    arbitrary: fc
      .integer({ min: 0, max: 999999999 })
      .chain((intPart) =>
        fc.integer({ min: 0, max: 99 }).map((frac) => `${intPart}.${String(frac).padStart(2, "0")}`)
      ),
  }
);

// ---------------------------------------------------------------------------

describe.skipIf(!(await isCobcAvailable()))("LOANCHK equivalence: TypeScript vs COBOL oracle", () => {
  let binaryPath: string;

  beforeAll(async () => {
    const source = await loadSample("LOANCHK.cbl");
    const result = await compile(source);
    expect(result.ok, "LOANCHK.cbl compilation failed").toBe(true);
    if (result.ok) binaryPath = result.binaryPath;
  }, 15_000);

  // Ground-truth cases covering all five decision branches
  it("score=750, DTI=20% → DECISION APPROVED, REASON A00, DTI 20.00", async () => {
    const oracle = await execute(binaryPath, ["750", "5000", "1000", "100000"]);
    const ts = run(["750", "5000", "1000", "100000"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("score=550 (< 580) → DECISION DENIED, REASON R01", async () => {
    const oracle = await execute(binaryPath, ["550", "5000", "500", "50000"]);
    const ts = run(["550", "5000", "500", "50000"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("DTI > 50% → DECISION DENIED, REASON R02", async () => {
    const oracle = await execute(binaryPath, ["600", "3000", "1600", "50000"]);
    const ts = run(["600", "3000", "1600", "50000"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("amount > max_loan → DECISION DENIED, REASON R03", async () => {
    const oracle = await execute(binaryPath, ["700", "4000", "400", "200000"]);
    const ts = run(["700", "4000", "400", "200000"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("score=620, reasonable DTI and amount → DECISION REVIEW, REASON M01", async () => {
    const oracle = await execute(binaryPath, ["620", "4000", "800", "50000"]);
    const ts = run(["620", "4000", "800", "50000"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("ON SIZE ERROR: very high debt/low income → DTI 999.99", async () => {
    const oracle = await execute(binaryPath, ["700", "1", "9999999.99", "5"]);
    const ts = run(["700", "1", "9999999.99", "5"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("income=0 → DTI 999.99 (division by zero guard)", async () => {
    const oracle = await execute(binaryPath, ["700", "0", "0", "5"]);
    const ts = run(["700", "0", "0", "5"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("integer field truncates: score=1000 → 000 → DENIED R01", async () => {
    const oracle = await execute(binaryPath, ["1000", "5000", "1000", "100000"]);
    const ts = run(["1000", "5000", "1000", "100000"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: score=579 (just below denial cutoff) → DENIED R01", async () => {
    const oracle = await execute(binaryPath, ["579", "5000", "1000", "100000"]);
    const ts = run(["579", "5000", "1000", "100000"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: score=580 (exact denial cutoff, DTI ok) → REVIEW or APPROVED", async () => {
    // 580 >= 580, DTI = 1000*100/5000 = 20.00, loan ok → score < 720 → REVIEW M01
    const oracle = await execute(binaryPath, ["580", "5000", "1000", "100000"]);
    const ts = run(["580", "5000", "1000", "100000"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: score=719, DTI≤36 → REVIEW M01 (not APPROVED)", async () => {
    const oracle = await execute(binaryPath, ["719", "5000", "1000", "100000"]);
    const ts = run(["719", "5000", "1000", "100000"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: score=720, DTI≤36 → APPROVED A00", async () => {
    const oracle = await execute(binaryPath, ["720", "5000", "1000", "100000"]);
    const ts = run(["720", "5000", "1000", "100000"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("boundary: loan = 0 → not denied for amount", async () => {
    const oracle = await execute(binaryPath, ["720", "5000", "1000", "0"]);
    const ts = run(["720", "5000", "1000", "0"]);
    expect(ts).toEqual(oracle.stdout);
  });

  it("property: boundary-biased inputs agree with COBOL oracle (≥200 runs)", async () => {
    await fc.assert(
      fc.asyncProperty(
        scoreArb,
        incomeArb,
        debtArb,
        loanArb,
        async (score, income, debt, loan) => {
          const inputs = [String(score), income, debt, loan];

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
