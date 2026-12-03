import { Decimal, numval, roundHalfAwayFromZero, fitToPic, NonTerminationError } from "@necromancer/decimal";
import type { ProgramSpec } from "@necromancer/llm";

/**
 * Formats a Decimal value for COBOL PIC Z(10)9.99 display, then FUNCTION TRIM.
 *
 * PIC Z(10)9.99 has 11 integer digits (10 leading-zero-suppressed + 1 always-shown)
 * and 2 fractional digits, with an explicit decimal point in DISPLAY.
 * FUNCTION TRIM strips leading spaces produced by the Z picture characters.
 *
 * Example: 1000.50 → "1000.50"
 */
function formatZ10_9_99(value: Decimal): string {
  // Clamp/fit to PIC 9(11)V99 (11 integer digits, 2 fractional)
  const fitted = fitToPic(value, 11, 2, false);
  // Format with exactly 2 decimal places
  const str = fitted.toFixed(2);
  return str;
}

export const spec: ProgramSpec = {
  name: "INTEREST",
  description: "Compound interest calculator — yearly compounding with half-up rounding each year",
  inputs: [
    {
      name: "principal",
      kind: "decimal",
      min: 0,
      max: 999999999.99,
      scale: 2,
    },
    {
      name: "rate",
      kind: "decimal",
      min: 0,
      max: 99.9999,
      scale: 4,
    },
    {
      name: "years",
      kind: "integer",
      min: 0,
      max: 99,
      scale: 0,
    },
  ],
  outputs: [
    { name: "BALANCE", description: "Final balance after yearly compounding, trimmed", picClause: "PIC Z(10)9.99" },
    { name: "INTEREST", description: "Total interest earned, trimmed", picClause: "PIC Z(10)9.99" },
  ],
  businessRules: [
    {
      description:
        "Each year: WS-YEAR-INT = WS-BALANCE * WS-RATE / 100, ROUNDED (half-away-from-zero). " +
        "WS-YEAR-INT and WS-BALANCE are accumulated over all years.",
      cobolLines: [29, 30, 31, 32, 33, 34],
    },
    {
      description:
        "WS-BALANCE is clamped to PIC 9(11)V99 (11 integer digits, 2 fractional) on each assignment.",
      cobolLines: [15, 28, 32],
    },
    {
      description:
        "Output is formatted as PIC Z(10)9.99 (11 integer digits with leading-zero suppression, explicit decimal point) then FUNCTION TRIM removes leading spaces.",
      cobolLines: [19, 35, 36, 37, 38],
    },
  ],
  numericEdgeCases: [
    "Annual interest is ROUNDED (round half away from zero) before being added to balance.",
    "WS-BALANCE and WS-TOTAL-INT overflow if the computed value exceeds 9(11)V99 — integer digits wrap mod 10^11.",
    "rate = 0 means no growth; balance and interest stay at principal / 0.",
    "years = 0 means zero iterations; output is principal / 0.",
    "years = 99 never terminates: loop counter WS-I PIC 9(2) wraps from 99 to 00 (legacy hang, reproduced as NonTerminationError).",
  ],
};

/**
 * Replicates INTEREST.cbl exactly.
 *
 * Input lines (one per line):
 *   [0] principal  — parsed with numval, stored in PIC 9(9)V99
 *   [1] rate       — parsed with numval, stored in PIC 9(2)V9(4)
 *   [2] years      — parsed with numval, stored in PIC 9(2) (integer)
 *
 * Output lines:
 *   "BALANCE <formatted>"
 *   "INTEREST <formatted>"
 */
export function run(input: string[]): string[] {
  // Parse inputs — COBOL assigns via FUNCTION NUMVAL then stores in fixed PIC fields
  const rawPrincipal = numval(input[0] ?? "");
  const rawRate = numval(input[1] ?? "");
  const rawYears = numval(input[2] ?? "");

  // Fit to their PIC fields (truncate fractional, wrap integer overflow)
  // WS-PRINCIPAL PIC 9(9)V99  → 9 integer digits, 2 fractional, unsigned
  let wsBalance = fitToPic(rawPrincipal, 9, 2, false);
  // WS-RATE PIC 9(2)V9(4) → 2 integer digits, 4 fractional, unsigned
  const wsRate = fitToPic(rawRate, 2, 4, false);
  // WS-YEARS PIC 9(2) → 2 integer digits, 0 fractional, unsigned
  const wsYears = fitToPic(rawYears, 2, 0, false).toNumber();

  // WS-BALANCE PIC 9(11)V99 — start with principal
  // (WS-PRINCIPAL is 9 integer digits, WS-BALANCE is 11; assignment fits fine)
  let wsTotalInt = new Decimal(0);

  // PERFORM VARYING WS-I FROM 1 BY 1 UNTIL WS-I > WS-YEARS
  // WS-I is PIC 9(2): after 99 it wraps to 00, so with WS-YEARS = 99 the UNTIL
  // condition is never true and the COBOL program loops forever. Reproduce the
  // legacy hang explicitly instead of silently "fixing" it.
  if (wsYears >= 99) {
    throw new NonTerminationError(
      "WS-I PIC 9(2) wraps from 99 to 00, so UNTIL WS-I > 99 is never true"
    );
  }
  for (let i = 1; i <= wsYears; i++) {
    // COMPUTE WS-YEAR-INT ROUNDED = WS-BALANCE * WS-RATE / 100
    const yearIntExact = wsBalance.mul(wsRate).div(100);
    const wsYearInt = roundHalfAwayFromZero(yearIntExact, 2);
    // Fit to PIC 9(11)V99
    const wsYearIntFit = fitToPic(wsYearInt, 11, 2, false);

    // ADD WS-YEAR-INT TO WS-BALANCE
    const newBalance = wsBalance.plus(wsYearIntFit);
    wsBalance = fitToPic(newBalance, 11, 2, false);

    // ADD WS-YEAR-INT TO WS-TOTAL-INT
    const newTotalInt = wsTotalInt.plus(wsYearIntFit);
    wsTotalInt = fitToPic(newTotalInt, 11, 2, false);
  }

  // Output: MOVE WS-BALANCE TO WS-OUT → DISPLAY "BALANCE " FUNCTION TRIM(WS-OUT)
  const balanceStr = formatZ10_9_99(wsBalance);
  const interestStr = formatZ10_9_99(wsTotalInt);

  return [`BALANCE ${balanceStr}`, `INTEREST ${interestStr}`];
}
