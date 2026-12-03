/**
 * Integration tests: compile() + execute() against the demo COBOL programs.
 *
 * These tests require `cobc` (GnuCOBOL) on PATH. When it is absent the entire
 * suite is skipped automatically, keeping CI green on machines without GnuCOBOL.
 */

import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { compile } from "./compile.js";
import { execute } from "./execute.js";

const execFileAsync = promisify(execFile);

// Resolve the workspace root (packages/oracle/src → ../../..)
const __dirname = fileURLToPath(new URL(".", import.meta.url));
const SAMPLES_DIR = join(__dirname, "..", "..", "..", "samples", "cobol");

async function cobcAvailable(): Promise<boolean> {
  try {
    await execFileAsync("cobc", ["--version"]);
    return true;
  } catch {
    return false;
  }
}

/** Load a sample COBOL file by its basename (e.g. "INTEREST.cbl"). */
async function loadSample(name: string): Promise<string> {
  return readFile(join(SAMPLES_DIR, name), "utf8");
}

// ---------------------------------------------------------------------------
// INTEREST.cbl
// Inputs:  principal (9(9)V99), annual rate % (9(2)V9(4)), years (9(2))
// Outputs: "BALANCE <value>", "INTEREST <value>"
//          Values formatted with PIC Z(10)9.99, TRIM applied.
//
// Interest is ROUNDED (half-up) each year on the running balance.
// ---------------------------------------------------------------------------

describe.skipIf(!(await cobcAvailable()))("INTEREST.cbl – compile + execute", () => {
  let binaryPath: string;

  it("compiles INTEREST.cbl without errors", async () => {
    const source = await loadSample("INTEREST.cbl");
    const result = await compile(source);
    expect(result.ok, "compilation failed").toBe(true);
    if (result.ok) {
      binaryPath = result.binaryPath;
    }
  }, 15_000);

  // principal=1000, rate=5, years=1
  // Year 1: 1000 * 5/100 = 50.00 → balance=1050.00, total_interest=50.00
  it("1 000 principal @ 5 % for 1 year → 1050.00 balance, 50.00 interest", async () => {
    const r = await execute(binaryPath, ["1000", "5", "1"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("BALANCE 1050.00");
    expect(r.stdout[1]).toBe("INTEREST 50.00");
  });

  // principal=1000, rate=10, years=3
  // Y1: 100.00 → 1100.00 | Y2: 110.00 → 1210.00 | Y3: 121.00 → 1331.00  total=331.00
  it("1 000 principal @ 10 % for 3 years → 1331.00 balance, 331.00 interest", async () => {
    const r = await execute(binaryPath, ["1000", "10", "3"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("BALANCE 1331.00");
    expect(r.stdout[1]).toBe("INTEREST 331.00");
  });

  // Boundary: principal=0 – no growth regardless of rate/years
  it("principal=0 → balance 0.00 and interest 0.00", async () => {
    const r = await execute(binaryPath, ["0", "5", "5"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("BALANCE 0.00");
    expect(r.stdout[1]).toBe("INTEREST 0.00");
  });

  // Boundary: rate=0 – balance unchanged, no interest
  it("rate=0 → balance equals principal, interest 0.00", async () => {
    const r = await execute(binaryPath, ["10000", "0", "10"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("BALANCE 10000.00");
    expect(r.stdout[1]).toBe("INTEREST 0.00");
  });

  // Fractional rate with rounding
  // principal=500, rate=7.5, years=2
  // Y1: 500 * 0.075 = 37.50 → balance=537.50
  // Y2: 537.50 * 0.075 = 40.3125 → ROUNDED half-up = 40.31 → balance=577.81  total=77.81
  it("500 principal @ 7.5 % for 2 years rounds correctly → 577.81 balance, 77.81 interest", async () => {
    const r = await execute(binaryPath, ["500", "7.5", "2"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("BALANCE 577.81");
    expect(r.stdout[1]).toBe("INTEREST 77.81");
  });
});

// ---------------------------------------------------------------------------
// PAYROLL.cbl
// Inputs:  hours worked (9(3)V99), hourly rate (9(4)V99)
// Rules:   hours > 40 → overtime at 1.5x; tax brackets 0/10/20 %; all ROUNDED
// Outputs: "GROSS <value>", "TAX <value>", "NET <value>"
//          Values formatted with PIC Z(6)9.99, TRIM applied.
// ---------------------------------------------------------------------------

describe.skipIf(!(await cobcAvailable()))("PAYROLL.cbl – compile + execute", () => {
  let binaryPath: string;

  it("compiles PAYROLL.cbl without errors", async () => {
    const source = await loadSample("PAYROLL.cbl");
    const result = await compile(source);
    expect(result.ok, "compilation failed").toBe(true);
    if (result.ok) {
      binaryPath = result.binaryPath;
    }
  }, 15_000);

  // Normal week: 40 h @ $25 → gross=1000, tax bracket 500-1500 → tax=(1000-500)*0.10=50, net=950
  it("40 hours @ 25.00/h (no overtime) → GROSS 1000.00, TAX 50.00, NET 950.00", async () => {
    const r = await execute(binaryPath, ["40", "25"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("GROSS 1000.00");
    expect(r.stdout[1]).toBe("TAX 50.00");
    expect(r.stdout[2]).toBe("NET 950.00");
  });

  // Overtime: 50 h @ $20 → reg=800, ot=10*20*1.5=300, gross=1100
  //           tax=(1100-500)*0.10=60, net=1040
  it("50 hours @ 20.00/h (10 h overtime) → GROSS 1100.00, TAX 60.00, NET 1040.00", async () => {
    const r = await execute(binaryPath, ["50", "20"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("GROSS 1100.00");
    expect(r.stdout[1]).toBe("TAX 60.00");
    expect(r.stdout[2]).toBe("NET 1040.00");
  });

  // Edge: 0 hours → gross=0, tax=0 (≤500 bracket), net=0
  it("0 hours → GROSS 0.00, TAX 0.00, NET 0.00", async () => {
    const r = await execute(binaryPath, ["0", "15"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("GROSS 0.00");
    expect(r.stdout[1]).toBe("TAX 0.00");
    expect(r.stdout[2]).toBe("NET 0.00");
  });

  // High earner hitting 20 % bracket
  // 45 h @ $50: reg=2000, ot=5*50*1.5=375, gross=2375
  // tax=100+(2375-1500)*0.20=100+175=275, net=2100
  it("45 hours @ 50.00/h (high earner, >1500) → GROSS 2375.00, TAX 275.00, NET 2100.00", async () => {
    const r = await execute(binaryPath, ["45", "50"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("GROSS 2375.00");
    expect(r.stdout[1]).toBe("TAX 275.00");
    expect(r.stdout[2]).toBe("NET 2100.00");
  });
});

// ---------------------------------------------------------------------------
// LOANCHK.cbl
// Inputs:  credit score (9(3)), monthly income (9(7)V99), monthly debt (9(7)V99),
//          requested loan amount (9(9)V99)
// Logic:   DTI = debt*100/income (ROUNDED).  max_loan = income*36.
//          DENIED  R01 – score < 580
//          DENIED  R02 – DTI > 50
//          DENIED  R03 – amount > max_loan
//          APPROVED A00 – score >= 720 AND DTI <= 36
//          REVIEW  M01 – otherwise
// Outputs: "DECISION <value>", "REASON <value>", "DTI <value>"
//          DECISION uses FUNCTION TRIM; REASON is PIC X(3) (exact width, no trim);
//          DTI uses PIC ZZ9.99 with TRIM.
// ---------------------------------------------------------------------------

describe.skipIf(!(await cobcAvailable()))("LOANCHK.cbl – compile + execute", () => {
  let binaryPath: string;

  it("compiles LOANCHK.cbl without errors", async () => {
    const source = await loadSample("LOANCHK.cbl");
    const result = await compile(source);
    expect(result.ok, "compilation failed").toBe(true);
    if (result.ok) {
      binaryPath = result.binaryPath;
    }
  }, 15_000);

  // Perfect applicant: score=750, income=5000, debt=1000, amount=100000
  // DTI=1000*100/5000=20.00; max_loan=180000; score>=720 and DTI<=36 → APPROVED A00
  it("score=750, DTI=20 %, amount<max_loan → DECISION APPROVED, REASON A00", async () => {
    const r = await execute(binaryPath, ["750", "5000", "1000", "100000"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("DECISION APPROVED");
    expect(r.stdout[1]).toBe("REASON A00");
    expect(r.stdout[2]).toBe("DTI 20.00");
  });

  // Low credit score: score=550 → DENIED R01 (checked first regardless of DTI)
  it("score=550 (below 580) → DECISION DENIED, REASON R01", async () => {
    const r = await execute(binaryPath, ["550", "5000", "500", "50000"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("DECISION DENIED");
    expect(r.stdout[1]).toBe("REASON R01");
    expect(r.stdout[2]).toBe("DTI 10.00");
  });

  // High DTI: score=600, income=3000, debt=1600 → DTI=1600*100/3000=53.33 > 50 → DENIED R02
  it("DTI > 50 % → DECISION DENIED, REASON R02", async () => {
    const r = await execute(binaryPath, ["600", "3000", "1600", "50000"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("DECISION DENIED");
    expect(r.stdout[1]).toBe("REASON R02");
    expect(r.stdout[2]).toBe("DTI 53.33");
  });

  // Amount exceeds max loan: score=700, income=4000, debt=400, amount=200000
  // DTI=10.00; max_loan=144000; amount > max_loan → DENIED R03
  it("loan amount > max (income*36) → DECISION DENIED, REASON R03", async () => {
    const r = await execute(binaryPath, ["700", "4000", "400", "200000"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("DECISION DENIED");
    expect(r.stdout[1]).toBe("REASON R03");
    expect(r.stdout[2]).toBe("DTI 10.00");
  });

  // Manual review: score=620, income=4000, debt=800, amount=50000
  // DTI=20.00; max_loan=144000; score < 720 → OTHER → REVIEW M01
  it("score 620, reasonable DTI and amount → DECISION REVIEW, REASON M01", async () => {
    const r = await execute(binaryPath, ["620", "4000", "800", "50000"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout[0]).toBe("DECISION REVIEW");
    expect(r.stdout[1]).toBe("REASON M01");
    expect(r.stdout[2]).toBe("DTI 20.00");
  });
});
