import Decimal from "decimal.js";

export { Decimal };

/**
 * Truncates `value` toward zero to `scale` decimal places.
 *
 * This matches COBOL's default assignment behaviour: extra fractional digits are
 * dropped without rounding.
 *
 * @example
 * truncateToScale(new Decimal("1.009"), 2)   // → 1.00
 * truncateToScale(new Decimal("-1.009"), 2)  // → -1.00
 */
export function truncateToScale(value: Decimal, scale: number): Decimal {
  return value.toDecimalPlaces(scale, Decimal.ROUND_DOWN);
}

/**
 * Rounds `value` to `scale` decimal places using "round half away from zero".
 *
 * This matches COBOL `ROUNDED` behaviour: 0.5 rounds away from zero regardless
 * of sign.
 *
 * @example
 * roundHalfAwayFromZero(new Decimal("1.005"), 2)   // → 1.01
 * roundHalfAwayFromZero(new Decimal("-1.005"), 2)  // → -1.01
 * roundHalfAwayFromZero(new Decimal("1.004"), 2)   // → 1.00
 */
export function roundHalfAwayFromZero(value: Decimal, scale: number): Decimal {
  return value.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
}

/**
 * Applies COBOL PIC-clause overflow: wraps integer digits and truncates the
 * fractional part to fit `PIC 9(intDigits)V9(scale)` (or `S9(intDigits)V9(scale)`
 * when `signed` is true).
 *
 * Overflow rule: only the low-order `intDigits` digits of the integer part are
 * kept (equivalent to `mod 10^intDigits`).
 *
 * When `signed` is false and the value is negative after truncation the sign is
 * dropped (unsigned overflow wraps to positive).
 *
 * @example
 * fitToPic(new Decimal("1234.567"), 3, 2, false)  // → 234.56
 * fitToPic(new Decimal("-5.5"),     2, 1, false)  // →   5.5  (unsigned: sign dropped)
 * fitToPic(new Decimal("-5.5"),     2, 1, true)   // →  -5.5
 */
export function fitToPic(
  value: Decimal,
  intDigits: number,
  scale: number,
  signed: boolean
): Decimal {
  // 1. Truncate fractional part to `scale` (toward zero — COBOL default).
  const truncated = truncateToScale(value, scale);

  // 2. Separate sign, integer part, and fractional part.
  const isNegative = truncated.isNegative();
  const abs = truncated.abs();

  // 3. Wrap integer part to `intDigits` low-order digits.
  const modulus = new Decimal(10).pow(intDigits);
  // Keep only the integer portion for the modulo, then reattach the fractional part.
  const intPart = abs.floor();
  const fracPart = abs.minus(intPart);
  const wrappedInt = intPart.mod(modulus);
  const wrappedAbs = wrappedInt.plus(fracPart);

  // 4. Re-apply sign if the PIC is signed; unsigned fields ignore the sign.
  if (signed && isNegative) {
    return wrappedAbs.negated();
  }
  return wrappedAbs;
}

/**
 * Parses a COBOL NUMVAL-style string into a `Decimal`.
 *
 * Rules:
 * - Leading and trailing spaces are stripped.
 * - An optional leading `+` or `-` sign is recognised.
 * - The numeric value may contain a single decimal point.
 * - Any string that does not match a recognisable number returns `0`.
 *
 * @example
 * numval(" 123.45")  // → 123.45
 * numval("+1.5")     // → 1.5
 * numval("-0.5")     // → -0.5
 * numval("")         // → 0
 * numval("abc")      // → 0
 */
export function numval(str: string): Decimal {
  const trimmed = str.trim();

  if (trimmed === "") {
    return new Decimal(0);
  }

  // Match an optional sign followed by digits with an optional decimal point.
  const match = /^([+-]?)(\d+(?:\.\d*)?)$/.exec(trimmed);

  if (match === null) {
    return new Decimal(0);
  }

  const sign = match[1] ?? "";
  const digits = match[2] ?? "0";
  const normalized = sign + digits;

  try {
    return new Decimal(normalized);
  } catch {
    return new Decimal(0);
  }
}

/**
 * Thrown by a resurrected module when the original COBOL program would never
 * terminate on this input (for example a `PIC 9(2)` loop counter that wraps
 * from 99 to 00, so `UNTIL WS-I > 99` is never true).
 *
 * The ritual treats "COBOL timed out" + "TypeScript threw NonTerminationError"
 * as agreement: the legacy hang is reproduced and made explicit, not silently fixed.
 *
 * Detection uses `error.name`, so it also works for modules evaluated in a
 * separate VM context.
 */
export class NonTerminationError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "NonTerminationError";
  }
}

export function isNonTermination(err: unknown): boolean {
  // No instanceof: errors created in another VM context have a different Error.
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: unknown }).name === "NonTerminationError"
  );
}
