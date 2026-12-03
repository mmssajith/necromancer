import { describe, it, expect } from "vitest";
import Decimal from "decimal.js";
import {
  truncateToScale,
  roundHalfAwayFromZero,
  fitToPic,
  numval,
} from "./index.js";

// ---------------------------------------------------------------------------
// truncateToScale
// ---------------------------------------------------------------------------

describe("truncateToScale", () => {
  it("truncates positive value toward zero", () => {
    expect(truncateToScale(new Decimal("1.009"), 2).toFixed(2)).toBe("1.00");
  });

  it("truncates negative value toward zero (not down)", () => {
    // -1.009 truncated toward zero → -1.00, not -1.01
    expect(truncateToScale(new Decimal("-1.009"), 2).toFixed(2)).toBe("-1.00");
  });

  it("leaves exact value unchanged", () => {
    expect(truncateToScale(new Decimal("1.50"), 2).toFixed(2)).toBe("1.50");
  });

  it("truncates to zero scale (integer truncation)", () => {
    expect(truncateToScale(new Decimal("3.9"), 0).toFixed(0)).toBe("3");
  });

  it("truncates zero correctly", () => {
    expect(truncateToScale(new Decimal("0.009"), 2).toFixed(2)).toBe("0.00");
  });

  it("handles already-exact scale", () => {
    expect(truncateToScale(new Decimal("2.50"), 2).toFixed(2)).toBe("2.50");
  });
});

// ---------------------------------------------------------------------------
// roundHalfAwayFromZero
// ---------------------------------------------------------------------------

describe("roundHalfAwayFromZero", () => {
  it("rounds 1.005 up to 1.01", () => {
    expect(roundHalfAwayFromZero(new Decimal("1.005"), 2).toFixed(2)).toBe(
      "1.01"
    );
  });

  it("rounds -1.005 to -1.01 (away from zero)", () => {
    expect(roundHalfAwayFromZero(new Decimal("-1.005"), 2).toFixed(2)).toBe(
      "-1.01"
    );
  });

  it("rounds 1.004 down to 1.00", () => {
    expect(roundHalfAwayFromZero(new Decimal("1.004"), 2).toFixed(2)).toBe(
      "1.00"
    );
  });

  it("rounds 2.5 to 3 at scale 0", () => {
    expect(roundHalfAwayFromZero(new Decimal("2.5"), 0).toFixed(0)).toBe("3");
  });

  it("rounds -2.5 to -3 (away from zero) at scale 0", () => {
    expect(roundHalfAwayFromZero(new Decimal("-2.5"), 0).toFixed(0)).toBe("-3");
  });

  it("leaves exact value unchanged", () => {
    expect(roundHalfAwayFromZero(new Decimal("1.50"), 2).toFixed(2)).toBe(
      "1.50"
    );
  });
});

// ---------------------------------------------------------------------------
// fitToPic
// ---------------------------------------------------------------------------

describe("fitToPic", () => {
  it("wraps integer overflow keeping low-order digits (unsigned)", () => {
    // PIC 999 — 1234 → 234
    expect(fitToPic(new Decimal("1234.56"), 3, 2, false).toFixed(2)).toBe(
      "234.56"
    );
  });

  it("wraps PIC 99 overflow (1234 → 34)", () => {
    expect(fitToPic(new Decimal("1234"), 2, 0, false).toFixed(0)).toBe("34");
  });

  it("drops sign for unsigned negative values", () => {
    // -5.5 unsigned → 5.5
    expect(fitToPic(new Decimal("-5.5"), 2, 1, false).toFixed(1)).toBe("5.5");
  });

  it("preserves sign for signed negative values", () => {
    expect(fitToPic(new Decimal("-5.5"), 2, 1, true).toFixed(1)).toBe("-5.5");
  });

  it("truncates fractional part to scale", () => {
    // scale=1, so .56 → .5
    expect(fitToPic(new Decimal("12.56"), 2, 1, false).toFixed(1)).toBe("12.5");
  });

  it("wraps and truncates together", () => {
    // 1234.567 → truncate frac to 2 → 1234.56 → int wrap to 3 digits → 234.56
    expect(fitToPic(new Decimal("1234.567"), 3, 2, false).toFixed(2)).toBe(
      "234.56"
    );
  });

  it("zero value returns zero", () => {
    expect(fitToPic(new Decimal("0"), 3, 2, false).toFixed(2)).toBe("0.00");
  });

  it("exactly at PIC boundary is unchanged", () => {
    // 999.99 fits PIC 999 V99 exactly
    expect(fitToPic(new Decimal("999.99"), 3, 2, false).toFixed(2)).toBe(
      "999.99"
    );
  });
});

// ---------------------------------------------------------------------------
// numval
// ---------------------------------------------------------------------------

describe("numval", () => {
  it("parses plain integer", () => {
    expect(numval("123").toNumber()).toBe(123);
  });

  it("strips leading and trailing spaces", () => {
    expect(numval(" 123.45 ").toNumber()).toBe(123.45);
  });

  it("handles explicit plus sign", () => {
    expect(numval("+1.5").toNumber()).toBe(1.5);
  });

  it("handles negative sign", () => {
    expect(numval("-0.5").toNumber()).toBe(-0.5);
  });

  it("returns 0 for empty string", () => {
    expect(numval("").toNumber()).toBe(0);
  });

  it("returns 0 for whitespace-only string", () => {
    expect(numval("   ").toNumber()).toBe(0);
  });

  it("returns 0 for non-numeric string", () => {
    expect(numval("abc").toNumber()).toBe(0);
  });

  it("returns 0 for mixed alphanumeric", () => {
    expect(numval("12abc").toNumber()).toBe(0);
  });

  it("parses zero", () => {
    expect(numval("0").toNumber()).toBe(0);
  });

  it("parses decimal with no leading digits", () => {
    // ".5" is not standard NUMVAL but guard against it — returns 0 (no leading digit)
    expect(numval(".5").toNumber()).toBe(0);
  });

  it("parses large number accurately (no float error)", () => {
    expect(numval("9999999999.99").equals(new Decimal("9999999999.99"))).toBe(
      true
    );
  });
});
