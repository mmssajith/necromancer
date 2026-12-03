import { Decimal, numval, roundHalfAwayFromZero, fitToPic } from "@necromancer/decimal";
import type { ProgramSpec } from "@necromancer/llm";

/**
 * Formats a Decimal value for COBOL PIC Z(6)9.99 display, then FUNCTION TRIM.
 *
 * PIC Z(6)9.99 has 7 integer digits (6 leading-zero-suppressed + 1 always-shown)
 * and 2 fractional digits, with an explicit decimal point in DISPLAY.
 * FUNCTION TRIM strips the leading spaces produced by the Z picture characters.
 *
 * Example: 1234.56 → "1234.56"   (leading spaces trimmed)
 *           0.00  → "0.00"       (the mandatory last 9 stays)
 */
function formatZ6_9_99(value: Decimal): string {
  // Fit to PIC 9(7)V99 (7 integer digits, 2 fractional, unsigned)
  const fitted = fitToPic(value, 7, 2, false);
  return fitted.toFixed(2);
}

export const spec: ProgramSpec = {
  name: "PAYROLL",
  description:
    "Weekly gross-to-net pay calculator with 1.5× overtime above 40 hours and three-bracket income tax",
  inputs: [
    {
      name: "hours",
      kind: "decimal",
      min: 0,
      max: 999.99,
      scale: 2,
    },
    {
      name: "rate",
      kind: "decimal",
      min: 0,
      max: 9999.99,
      scale: 2,
    },
  ],
  outputs: [
    { name: "GROSS", description: "Gross pay including 1.5x overtime, trimmed", picClause: "PIC Z(6)9.99" },
    { name: "TAX", description: "Tax from the bracket table, trimmed", picClause: "PIC Z(6)9.99" },
    { name: "NET", description: "Gross minus tax, trimmed", picClause: "PIC Z(6)9.99" },
  ],
  businessRules: [
    {
      description:
        "Hours above 40 are overtime hours. Regular hours = min(hours, 40). " +
        "GROSS = (reg hours × rate) + (OT hours × rate × 1.5), ROUNDED.",
      cobolLines: [28, 29, 30, 31, 32, 33, 34, 35, 36, 37],
    },
    {
      description:
        "Tax brackets: GROSS ≤ 500 → TAX = 0; " +
        "500 < GROSS ≤ 1500 → TAX = (GROSS − 500) × 0.10, ROUNDED; " +
        "GROSS > 1500 → TAX = 100 + (GROSS − 1500) × 0.20, ROUNDED.",
      cobolLines: [38, 39, 40, 41, 42, 43, 44, 45, 46],
    },
    {
      description: "NET = GROSS − TAX (no ROUNDED; truncation toward zero).",
      cobolLines: [47],
    },
    {
      description:
        "Output is formatted as PIC Z(6)9.99 (7 integer digits with leading-zero suppression, explicit decimal point) then FUNCTION TRIM removes leading spaces.",
      cobolLines: [21, 48, 49, 50, 51, 52, 53],
    },
  ],
  numericEdgeCases: [
    "GROSS is ROUNDED; TAX is ROUNDED; NET is computed by plain subtraction (truncation).",
    "WS-GROSS/TAX/NET are PIC 9(7)V99 — overflow wraps integer digits mod 10^7.",
    "hours = 0 or rate = 0 → GROSS = 0, TAX = 0, NET = 0.",
  ],
};

/**
 * Replicates PAYROLL.cbl exactly.
 *
 * Input lines:
 *   [0] hours — parsed with numval, stored in PIC 9(3)V99
 *   [1] rate  — parsed with numval, stored in PIC 9(4)V99
 *
 * Output lines:
 *   "GROSS <formatted>"
 *   "TAX <formatted>"
 *   "NET <formatted>"
 */
export function run(input: string[]): string[] {
  const rawHours = numval(input[0] ?? "");
  const rawRate = numval(input[1] ?? "");

  // Fit inputs to their PIC fields
  // WS-HOURS PIC 9(3)V99 → 3 integer digits, 2 fractional, unsigned
  const wsHours = fitToPic(rawHours, 3, 2, false);
  // WS-RATE PIC 9(4)V99 → 4 integer digits, 2 fractional, unsigned
  const wsRate = fitToPic(rawRate, 4, 2, false);

  // Determine regular and overtime hours
  let wsRegHours: Decimal;
  let wsOtHours: Decimal;
  if (wsHours.gt(40)) {
    wsRegHours = new Decimal(40);
    wsOtHours = fitToPic(wsHours.minus(40), 3, 2, false);
  } else {
    wsRegHours = wsHours;
    wsOtHours = new Decimal(0);
  }

  // COMPUTE WS-GROSS ROUNDED = (WS-REG-HOURS * WS-RATE) + (WS-OT-HOURS * WS-RATE * 1.5)
  const grossExact = wsRegHours.mul(wsRate).plus(wsOtHours.mul(wsRate).mul("1.5"));
  let wsGross = fitToPic(roundHalfAwayFromZero(grossExact, 2), 7, 2, false);

  // Tax calculation
  let wsTax: Decimal;
  if (wsGross.lte(500)) {
    wsTax = new Decimal(0);
  } else if (wsGross.lte(1500)) {
    // COMPUTE WS-TAX ROUNDED = (WS-GROSS - 500) * 0.10
    const taxExact = wsGross.minus(500).mul("0.10");
    wsTax = fitToPic(roundHalfAwayFromZero(taxExact, 2), 7, 2, false);
  } else {
    // COMPUTE WS-TAX ROUNDED = 100 + (WS-GROSS - 1500) * 0.20
    const taxExact = new Decimal(100).plus(wsGross.minus(1500).mul("0.20"));
    wsTax = fitToPic(roundHalfAwayFromZero(taxExact, 2), 7, 2, false);
  }

  // COMPUTE WS-NET = WS-GROSS - WS-TAX  (no ROUNDED — plain assignment, truncates)
  const netExact = wsGross.minus(wsTax);
  const wsNet = fitToPic(netExact, 7, 2, false);

  return [
    `GROSS ${formatZ6_9_99(wsGross)}`,
    `TAX ${formatZ6_9_99(wsTax)}`,
    `NET ${formatZ6_9_99(wsNet)}`,
  ];
}
