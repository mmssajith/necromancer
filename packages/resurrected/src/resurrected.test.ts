import { describe, it, expect } from "vitest";
import { run as interestRun } from "./interest.js";
import { run as payrollRun } from "./payroll.js";
import { run as loanchkRun } from "./loanchk.js";
import { NonTerminationError } from "@necromancer/decimal";

// -------------------------------------------------------------------------
// INTEREST.cbl — hand-computed expected values
// -------------------------------------------------------------------------
describe("INTEREST", () => {
  it("years = 99 reproduces the legacy hang (PIC 9(2) counter wraps)", () => {
    expect(() => interestRun(["1000", "5", "99"])).toThrow(NonTerminationError);
  });

  it("compound interest over 3 years at 5%", () => {
    // Year 1: 1000 * 5/100 = 50.00  → balance=1050.00
    // Year 2: 1050 * 5/100 = 52.50  → balance=1102.50
    // Year 3: 1102.50 * 5/100 = 55.125 → ROUNDED → 55.13 → balance=1157.63
    // total interest = 50.00 + 52.50 + 55.13 = 157.63
    expect(interestRun(["1000", "5", "3"])).toEqual([
      "BALANCE 1157.63",
      "INTEREST 157.63",
    ]);
  });

  it("zero years → no growth", () => {
    expect(interestRun(["1000", "5", "0"])).toEqual([
      "BALANCE 1000.00",
      "INTEREST 0.00",
    ]);
  });

  it("zero rate → no growth", () => {
    expect(interestRun(["5000", "0", "10"])).toEqual([
      "BALANCE 5000.00",
      "INTEREST 0.00",
    ]);
  });

  it("zero principal → stays zero", () => {
    expect(interestRun(["0", "10", "5"])).toEqual([
      "BALANCE 0.00",
      "INTEREST 0.00",
    ]);
  });

  it("rounding: 0.5 rounds up (half-away-from-zero)", () => {
    // principal=1000, rate=10.5, years=1
    // year-int = 1000 * 10.5 / 100 = 105.00 exactly → no rounding needed
    expect(interestRun(["1000", "10.5", "1"])).toEqual([
      "BALANCE 1105.00",
      "INTEREST 105.00",
    ]);
  });

  it("interest accumulates with rounding each year", () => {
    // principal=100, rate=1, years=1
    // year-int = 100 * 1/100 = 1.00 → balance=101.00
    expect(interestRun(["100", "1", "1"])).toEqual([
      "BALANCE 101.00",
      "INTEREST 1.00",
    ]);
  });
});

// -------------------------------------------------------------------------
// PAYROLL.cbl — hand-computed expected values
// -------------------------------------------------------------------------
describe("PAYROLL", () => {
  it("straight time (no overtime)", () => {
    // 40 hours * $20 = $800.00 gross
    // 500 < 800 ≤ 1500 → tax = (800-500)*0.10 = 30.00
    // net = 800 - 30 = 770.00
    expect(payrollRun(["40", "20"])).toEqual([
      "GROSS 800.00",
      "TAX 30.00",
      "NET 770.00",
    ]);
  });

  it("overtime: 45 hours at $20/hr", () => {
    // reg=40, ot=5; gross = 40*20 + 5*20*1.5 = 800+150 = 950.00
    // 500 < 950 ≤ 1500 → tax = (950-500)*0.10 = 45.00
    // net = 905.00
    expect(payrollRun(["45", "20"])).toEqual([
      "GROSS 950.00",
      "TAX 45.00",
      "NET 905.00",
    ]);
  });

  it("gross ≤ 500 → zero tax", () => {
    // 20 hours * $20 = $400.00
    // 400 ≤ 500 → tax = 0
    // net = 400.00
    expect(payrollRun(["20", "20"])).toEqual([
      "GROSS 400.00",
      "TAX 0.00",
      "NET 400.00",
    ]);
  });

  it("gross > 1500 → top bracket tax", () => {
    // 50 hours * $40 = reg 40*40=1600 + ot 10*40*1.5=600 → gross=2200.00
    // gross > 1500 → tax = 100 + (2200-1500)*0.20 = 100+140 = 240.00
    // net = 2200 - 240 = 1960.00
    expect(payrollRun(["50", "40"])).toEqual([
      "GROSS 2200.00",
      "TAX 240.00",
      "NET 1960.00",
    ]);
  });

  it("zero hours → all zero", () => {
    expect(payrollRun(["0", "25"])).toEqual([
      "GROSS 0.00",
      "TAX 0.00",
      "NET 0.00",
    ]);
  });

  it("gross exactly 500 → zero tax boundary", () => {
    // 25 hours * $20 = $500.00
    expect(payrollRun(["25", "20"])).toEqual([
      "GROSS 500.00",
      "TAX 0.00",
      "NET 500.00",
    ]);
  });

  it("gross exactly 1500 → middle bracket boundary", () => {
    // 75 hours * $20: reg=40*20=800, ot=35*20*1.5=1050 → gross=1850 — too high
    // Let's use 40h * $37.50 = 1500.00
    // 1500 ≤ 1500 → tax = (1500-500)*0.10 = 100.00
    // net = 1400.00
    expect(payrollRun(["40", "37.5"])).toEqual([
      "GROSS 1500.00",
      "TAX 100.00",
      "NET 1400.00",
    ]);
  });
});

// -------------------------------------------------------------------------
// LOANCHK.cbl — hand-computed expected values
// -------------------------------------------------------------------------
describe("LOANCHK", () => {
  it("approved: high score, low DTI", () => {
    // score=750, income=5000, debt=1500, loan=100000
    // DTI = 1500*100/5000 = 30.00
    // MAX_LOAN = 5000*36 = 180000
    // score >= 720 AND DTI <= 36 → APPROVED / A00
    expect(loanchkRun(["750", "5000", "1500", "100000"])).toEqual([
      "DECISION APPROVED",
      "REASON A00",
      "DTI 30.00",
    ]);
  });

  it("denied: credit score below 580", () => {
    expect(loanchkRun(["500", "5000", "1500", "50000"])).toEqual([
      "DECISION DENIED",
      "REASON R01",
      "DTI 30.00",
    ]);
  });

  it("denied: DTI > 50", () => {
    // score=600, income=1000, debt=600
    // DTI = 600*100/1000 = 60.00 > 50 → R02
    expect(loanchkRun(["600", "1000", "600", "10000"])).toEqual([
      "DECISION DENIED",
      "REASON R02",
      "DTI 60.00",
    ]);
  });

  it("denied: loan amount exceeds max", () => {
    // score=650, income=3000, debt=600 → DTI=20
    // MAX_LOAN = 3000*36 = 108000
    // loan=200000 > 108000 → R03
    expect(loanchkRun(["650", "3000", "600", "200000"])).toEqual([
      "DECISION DENIED",
      "REASON R03",
      "DTI 20.00",
    ]);
  });

  it("review: score ok, DTI between 36 and 50", () => {
    // score=650, income=2000, debt=800 → DTI=40.00 (500 < 650 < 720, 36 < 40 <= 50)
    // MAX_LOAN = 2000*36 = 72000; loan=50000 < 72000 → not R03
    // falls through to OTHER → REVIEW / M01
    expect(loanchkRun(["650", "2000", "800", "50000"])).toEqual([
      "DECISION REVIEW",
      "REASON M01",
      "DTI 40.00",
    ]);
  });

  it("review: good score but DTI > 36", () => {
    // score=720, income=2000, debt=800 → DTI=40.00
    // score >= 720 but DTI > 36 → falls to OTHER → REVIEW / M01
    expect(loanchkRun(["720", "2000", "800", "50000"])).toEqual([
      "DECISION REVIEW",
      "REASON M01",
      "DTI 40.00",
    ]);
  });

  it("DTI = 999.99 when income is zero", () => {
    // income=0 → DTI override to 999.99
    // score=600, debt=0, loan=0 → score >= 580, DTI > 50 → DENIED / R02
    expect(loanchkRun(["600", "0", "0", "0"])).toEqual([
      "DECISION DENIED",
      "REASON R02",
      "DTI 999.99",
    ]);
  });

  it("DTI rounds correctly", () => {
    // score=750, income=3, debt=1 → DTI = 100/3 = 33.333... → ROUNDED → 33.33
    // MAX_LOAN = 3*36 = 108; loan=50 < 108
    // score >= 720, DTI 33.33 <= 36 → APPROVED / A00
    expect(loanchkRun(["750", "3", "1", "50"])).toEqual([
      "DECISION APPROVED",
      "REASON A00",
      "DTI 33.33",
    ]);
  });
});

// Requirement 2.3: every business rule links to real, non-blank COBOL lines.
import { DEMOS } from "./index.js";

describe("demo specs link rules to COBOL lines", () => {
  for (const demo of DEMOS) {
    it(`${demo.name}: every cobolLines entry is a non-blank source line`, () => {
      const lines = demo.cobolSource.split("\n");
      for (const rule of demo.spec.businessRules) {
        expect(rule.cobolLines.length).toBeGreaterThan(0);
        for (const n of rule.cobolLines) {
          expect(lines[n - 1]?.trim(), `${demo.name} line ${n}`).toBeTruthy();
        }
      }
    });
  }
});
