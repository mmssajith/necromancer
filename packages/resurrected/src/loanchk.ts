import { Decimal, numval, roundHalfAwayFromZero, fitToPic } from "@necromancer/decimal";
import type { ProgramSpec } from "@necromancer/llm";

/**
 * Formats a Decimal value for COBOL PIC ZZ9.99 display, then FUNCTION TRIM.
 *
 * PIC ZZ9.99 has 3 integer digits (2 leading-zero-suppressed + 1 always-shown)
 * and 2 fractional digits, with an explicit decimal point in DISPLAY.
 * FUNCTION TRIM strips the leading spaces produced by the Z characters.
 *
 * Example: 43.21 → "43.21"   (no leading space because < 100)
 *           5.00 → "5.00"
 *           0.00 → "0.00"   (last 9 always shown)
 *         123.45 → "123.45" (all three integer digits needed — no Z suppression possible)
 */
function formatZZ9_99(value: Decimal): string {
  // Fit to PIC 9(3)V99 (3 integer digits, 2 fractional, unsigned)
  const fitted = fitToPic(value, 3, 2, false);
  return fitted.toFixed(2);
}

export const spec: ProgramSpec = {
  name: "LOANCHK",
  description:
    "Loan eligibility decision table — evaluates credit score, debt-to-income ratio, and maximum loan amount",
  inputs: [
    {
      name: "creditScore",
      kind: "integer",
      min: 300,
      max: 850,
      scale: 0,
    },
    {
      name: "monthlyIncome",
      kind: "decimal",
      min: 0,
      max: 9999999.99,
      scale: 2,
    },
    {
      name: "monthlyDebt",
      kind: "decimal",
      min: 0,
      max: 9999999.99,
      scale: 2,
    },
    {
      name: "loanAmount",
      kind: "decimal",
      min: 0,
      max: 999999999.99,
      scale: 2,
    },
  ],
  outputs: [
    { name: "DECISION", description: "APPROVED, REFER or DENIED, trimmed", picClause: "PIC X(8)" },
    { name: "REASON", description: "Reason code, untrimmed (3 chars)", picClause: "PIC X(3)" },
    { name: "DTI", description: "Debt-to-income percent, trimmed", picClause: "PIC ZZ9.99" },
  ],
  businessRules: [
    {
      description:
        "DTI (debt-to-income %) = WS-DEBT × 100 / WS-INCOME, ROUNDED. " +
        "If income = 0, DTI is set to 999.99. " +
        "On SIZE ERROR (overflow of PIC 9(3)V99), DTI is also set to 999.99.",
      cobolLines: [31, 32, 33, 34, 35, 36, 37],
    },
    {
      description: "MAX-LOAN = WS-INCOME × 36 (no ROUNDED).",
      cobolLines: [38],
    },
    {
      description:
        "Decision priority (EVALUATE TRUE, top-down first match): " +
        "(1) SCORE < 580 → DENIED / R01; " +
        "(2) DTI > 50 → DENIED / R02; " +
        "(3) LOAN_AMOUNT > MAX_LOAN → DENIED / R03; " +
        "(4) SCORE ≥ 720 AND DTI ≤ 36 → APPROVED / A00; " +
        "(5) OTHERWISE → REVIEW / M01.",
      cobolLines: [39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55],
    },
    {
      description:
        "DTI output is formatted as PIC ZZ9.99 (3 integer digits with leading-zero suppression, explicit decimal point) then FUNCTION TRIM.",
      cobolLines: [20, 56, 59],
    },
    {
      description:
        "DECISION is DISPLAY with FUNCTION TRIM of the PIC X(8) field — trailing spaces are removed.",
      cobolLines: [57],
    },
    {
      description: "REASON is DISPLAY of the 3-character PIC X(3) field — no trim, always 3 chars.",
      cobolLines: [58],
    },
  ],
  numericEdgeCases: [
    "WS-DTI is PIC 9(3)V99 — if the computed ratio exceeds 999.99, ON SIZE ERROR fires and DTI becomes 999.99.",
    "WS-INCOME = 0 causes explicit override to DTI 999.99, avoiding division by zero.",
    "MAX-LOAN = WS-INCOME × 36 is computed without ROUNDED; truncation applies at PIC 9(11)V99.",
  ],
};

/**
 * Replicates LOANCHK.cbl exactly.
 *
 * Input lines:
 *   [0] creditScore   — parsed with numval, stored in PIC 9(3)
 *   [1] monthlyIncome — parsed with numval, stored in PIC 9(7)V99
 *   [2] monthlyDebt   — parsed with numval, stored in PIC 9(7)V99
 *   [3] loanAmount    — parsed with numval, stored in PIC 9(9)V99
 *
 * Output lines:
 *   "DECISION APPROVED|REVIEW|DENIED"
 *   "REASON A00|M01|R01|R02|R03"
 *   "DTI <formatted ZZ9.99>"
 */
export function run(input: string[]): string[] {
  const rawScore = numval(input[0] ?? "");
  const rawIncome = numval(input[1] ?? "");
  const rawDebt = numval(input[2] ?? "");
  const rawAmount = numval(input[3] ?? "");

  // Fit inputs to their PIC fields
  // WS-SCORE PIC 9(3) → 3 integer digits, 0 fractional, unsigned
  const wsScore = fitToPic(rawScore, 3, 0, false).toNumber();
  // WS-INCOME PIC 9(7)V99 → 7 integer digits, 2 fractional, unsigned
  const wsIncome = fitToPic(rawIncome, 7, 2, false);
  // WS-DEBT PIC 9(7)V99 → 7 integer digits, 2 fractional, unsigned
  const wsDebt = fitToPic(rawDebt, 7, 2, false);
  // WS-AMOUNT PIC 9(9)V99 → 9 integer digits, 2 fractional, unsigned
  const wsAmount = fitToPic(rawAmount, 9, 2, false);

  // Compute DTI
  // WS-DTI PIC 9(3)V99 → 3 integer digits, 2 fractional, unsigned; max representable = 999.99
  let wsDti: Decimal;
  if (wsIncome.isZero()) {
    wsDti = new Decimal("999.99");
  } else {
    const dtiExact = wsDebt.mul(100).div(wsIncome);
    const dtiRounded = roundHalfAwayFromZero(dtiExact, 2);
    // ON SIZE ERROR: if the integer part has more than 3 digits, snap to 999.99
    const intPart = dtiRounded.abs().floor();
    if (intPart.gte(1000)) {
      wsDti = new Decimal("999.99");
    } else {
      wsDti = fitToPic(dtiRounded, 3, 2, false);
    }
  }

  // Compute MAX-LOAN = WS-INCOME * 36  (PIC 9(11)V99, no rounding)
  const wsMaxLoan = fitToPic(wsIncome.mul(36), 11, 2, false);

  // EVALUATE TRUE (first match wins)
  let wsDecision: string;
  let wsReason: string;

  if (wsScore < 580) {
    wsDecision = "DENIED";
    wsReason = "R01";
  } else if (wsDti.gt(50)) {
    wsDecision = "DENIED";
    wsReason = "R02";
  } else if (wsAmount.gt(wsMaxLoan)) {
    wsDecision = "DENIED";
    wsReason = "R03";
  } else if (wsScore >= 720 && wsDti.lte(36)) {
    wsDecision = "APPROVED";
    wsReason = "A00";
  } else {
    wsDecision = "REVIEW";
    wsReason = "M01";
  }

  // Format DTI output
  const dtiStr = formatZZ9_99(wsDti);

  // DISPLAY "DECISION " FUNCTION TRIM(WS-DECISION)  → trim trailing spaces from X(8)
  // DISPLAY "REASON " WS-REASON                      → 3-char field, no trim in COBOL source
  // DISPLAY "DTI " FUNCTION TRIM(WS-DTI-OUT)
  return [
    `DECISION ${wsDecision.trimEnd()}`,
    `REASON ${wsReason}`,
    `DTI ${dtiStr}`,
  ];
}
