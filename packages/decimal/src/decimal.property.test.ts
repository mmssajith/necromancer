/**
 * Property-based tests for COBOL decimal helpers.
 *
 * **Validates: Requirements 3.3**
 *
 * Uses fast-check to verify mathematical invariants that must hold across all
 * inputs, complementing the example-based tests in index.test.ts.
 */

import { describe, it } from "vitest";
import * as fc from "fast-check";
import Decimal from "decimal.js";
import {
  truncateToScale,
  roundHalfAwayFromZero,
  fitToPic,
  numval,
} from "./index.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Arbitrary for a Decimal value in a reasonable range, free of float noise. */
const decimalArb = fc
  .float({ min: -1e9, max: 1e9, noNaN: true })
  .map((v) => new Decimal(v.toFixed(6)));

/** Arbitrary for a scale (0–6 decimal places). */
const scaleArb = fc.integer({ min: 0, max: 6 });

/** Arbitrary for integer-digits count in a PIC clause (1–9). */
const intDigitsArb = fc.integer({ min: 1, max: 9 });

const NUM_RUNS = 200;

// ---------------------------------------------------------------------------
// truncateToScale
// ---------------------------------------------------------------------------

describe("truncateToScale — properties", () => {
  it("never increases magnitude: |truncate(v, s)| ≤ |v|", () => {
    fc.assert(
      fc.property(decimalArb, scaleArb, (v, s) => {
        const result = truncateToScale(v, s);
        return result.abs().lte(v.abs());
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("idempotent: truncate(truncate(v, s), s) === truncate(v, s)", () => {
    fc.assert(
      fc.property(decimalArb, scaleArb, (v, s) => {
        const once = truncateToScale(v, s);
        const twice = truncateToScale(once, s);
        return once.equals(twice);
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("scale is exact: result has at most s decimal places", () => {
    fc.assert(
      fc.property(decimalArb, scaleArb, (v, s) => {
        const result = truncateToScale(v, s);
        return result.decimalPlaces() <= s;
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("sign preserved: sign(truncate(v, s)) === sign(v) unless result is 0", () => {
    fc.assert(
      fc.property(decimalArb, scaleArb, (v, s) => {
        const result = truncateToScale(v, s);
        // If the result is zero, sign is not meaningful — allow any sign.
        if (result.isZero()) return true;
        return result.isNegative() === v.isNegative();
      }),
      { numRuns: NUM_RUNS }
    );
  });
});

// ---------------------------------------------------------------------------
// roundHalfAwayFromZero
// ---------------------------------------------------------------------------

describe("roundHalfAwayFromZero — properties", () => {
  it("error bounded: |round(v, s) - v| ≤ 0.5 × 10^(-s)", () => {
    fc.assert(
      fc.property(decimalArb, scaleArb, (v, s) => {
        const result = roundHalfAwayFromZero(v, s);
        const maxError = new Decimal(0.5).times(new Decimal(10).pow(-s));
        return result.minus(v).abs().lte(maxError);
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("idempotent: round(round(v, s), s) === round(v, s)", () => {
    fc.assert(
      fc.property(decimalArb, scaleArb, (v, s) => {
        const once = roundHalfAwayFromZero(v, s);
        const twice = roundHalfAwayFromZero(once, s);
        return once.equals(twice);
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("scale is exact: result has at most s decimal places", () => {
    fc.assert(
      fc.property(decimalArb, scaleArb, (v, s) => {
        const result = roundHalfAwayFromZero(v, s);
        return result.decimalPlaces() <= s;
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("symmetric: round(-v, s) === -round(v, s)", () => {
    fc.assert(
      fc.property(decimalArb, scaleArb, (v, s) => {
        const positiveRound = roundHalfAwayFromZero(v, s);
        const negativeRound = roundHalfAwayFromZero(v.negated(), s);
        return positiveRound.negated().equals(negativeRound);
      }),
      { numRuns: NUM_RUNS }
    );
  });
});

// ---------------------------------------------------------------------------
// fitToPic
// ---------------------------------------------------------------------------

describe("fitToPic — properties", () => {
  it("frac bounded: result has at most scale decimal places", () => {
    fc.assert(
      fc.property(
        decimalArb,
        intDigitsArb,
        scaleArb,
        fc.boolean(),
        (v, intDigits, scale, signed) => {
          const result = fitToPic(v, intDigits, scale, signed);
          return result.decimalPlaces() <= scale;
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("int bounded: integer part of result < 10^intDigits", () => {
    fc.assert(
      fc.property(
        decimalArb,
        intDigitsArb,
        scaleArb,
        fc.boolean(),
        (v, intDigits, scale, signed) => {
          const result = fitToPic(v, intDigits, scale, signed);
          const limit = new Decimal(10).pow(intDigits);
          return result.abs().lt(limit);
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("unsigned non-negative: when signed=false, result ≥ 0", () => {
    fc.assert(
      fc.property(decimalArb, intDigitsArb, scaleArb, (v, intDigits, scale) => {
        const result = fitToPic(v, intDigits, scale, false);
        return result.gte(0);
      }),
      { numRuns: NUM_RUNS }
    );
  });
});

// ---------------------------------------------------------------------------
// numval
// ---------------------------------------------------------------------------

describe("numval — properties", () => {
  it("round-trips with well-formatted decimals: numval(d.toFixed(s)) ≈ d", () => {
    fc.assert(
      fc.property(decimalArb, scaleArb, (d, s) => {
        // Truncate d to s places first so toFixed(s) is lossless.
        const truncated = truncateToScale(d, s);
        const str = truncated.toFixed(s);
        return numval(str).equals(truncated);
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("handles extra surrounding spaces: numval('  s  ') === numval(s.trim())", () => {
    // Generate valid numeric strings by formatting a Decimal.
    fc.assert(
      fc.property(decimalArb, scaleArb, (d, s) => {
        const str = d.toFixed(s);
        const padded = "  " + str + "  ";
        return numval(padded).equals(numval(str.trim()));
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("empty string returns 0", () => {
    fc.assert(
      fc.property(fc.constant(""), (s) => numval(s).equals(new Decimal(0))),
      { numRuns: 1 }
    );
  });

  it("non-numeric strings return 0", () => {
    // Generate strings that contain at least one letter, guaranteeing non-numeric.
    const alphaArb = fc
      .stringMatching(/[a-zA-Z]+/)
      .filter((s) => s.trim().length > 0);
    fc.assert(
      fc.property(alphaArb, (s) => numval(s).equals(new Decimal(0))),
      { numRuns: NUM_RUNS }
    );
  });
});
