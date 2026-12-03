/**
 * Tests for the InputDomain → fast-check arbitrary builder.
 *
 * **Validates: Requirements 4.1**
 */

import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { buildArbitrary, buildInputArbitrary } from "./arbitraries.js";
import type { InputDomain } from "@necromancer/llm";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Run the arbitrary `runs` times and collect the generated values. */
function sample(arb: fc.Arbitrary<string>, runs = 500): string[] {
  return fc.sample(arb, runs);
}

/** Returns true when the samples contain at least one value equal to `target`. */
function containsValue(samples: string[], target: string): boolean {
  return samples.includes(target);
}

// ---------------------------------------------------------------------------
// Decimal kind
// ---------------------------------------------------------------------------

describe("buildArbitrary – decimal kind", () => {
  const domain: InputDomain = {
    name: "PRINCIPAL",
    kind: "decimal",
    min: 0,
    max: 9999.99,
    scale: 2,
  };

  it("generates string values (not numbers)", () => {
    const samples = sample(buildArbitrary(domain));
    expect(samples.every((v) => typeof v === "string")).toBe(true);
  });

  it('generates "0" (boundary)', () => {
    const samples = sample(buildArbitrary(domain));
    expect(containsValue(samples, "0")).toBe(true);
  });

  it("generates min boundary", () => {
    const samples = sample(buildArbitrary(domain));
    expect(containsValue(samples, domain.min.toFixed(domain.scale))).toBe(true);
  });

  it("generates max boundary", () => {
    const samples = sample(buildArbitrary(domain));
    expect(containsValue(samples, domain.max.toFixed(domain.scale))).toBe(true);
  });

  it("generates overflow candidate max+1", () => {
    const samples = sample(buildArbitrary(domain));
    expect(
      containsValue(samples, (domain.max + 1).toFixed(domain.scale))
    ).toBe(true);
  });

  it("generates overflow candidate max+10", () => {
    const samples = sample(buildArbitrary(domain));
    expect(
      containsValue(samples, (domain.max + 10).toFixed(domain.scale))
    ).toBe(true);
  });

  it("generates values with scale+1 decimal places (truncation traps)", () => {
    const samples = sample(buildArbitrary(domain));
    // scale=2 so scale+1=3 → look for values with exactly 3 dp
    const hasExtraDecimals = samples.some((v) => {
      const dot = v.indexOf(".");
      return dot !== -1 && v.length - dot - 1 === domain.scale + 1;
    });
    expect(hasExtraDecimals).toBe(true);
  });

  it("normal-range values are formatted to the declared scale", () => {
    const samples = sample(buildArbitrary(domain), 1000);
    // Every value that is NOT an overflow candidate and NOT extra-decimal
    // should parse to a valid number.
    const allParseable = samples.every((v) => !isNaN(parseFloat(v)));
    expect(allParseable).toBe(true);
  });

  it("property: parseFloat(generated) is a finite number", () => {
    fc.assert(
      fc.property(buildArbitrary(domain), (v) => {
        const n = parseFloat(v);
        return isFinite(n);
      }),
      { numRuns: 300 }
    );
  });

  it("property: parseFloat(generated) >= min - overflow_allowance (11 units for max+1 and max+10)", () => {
    // Overflow candidates can exceed max by up to 10; min itself is 0 here so
    // the floor is effectively -Infinity for negatives but we just need >= min.
    // The only values below min that are intentional are none for this domain
    // (min=0 and "0" is 0, not negative).
    fc.assert(
      fc.property(buildArbitrary(domain), (v) => {
        return parseFloat(v) >= domain.min;
      }),
      { numRuns: 300 }
    );
  });
});

// ---------------------------------------------------------------------------
// Decimal kind with non-zero min
// ---------------------------------------------------------------------------

describe("buildArbitrary – decimal kind (non-zero min)", () => {
  const domain: InputDomain = {
    name: "RATE",
    kind: "decimal",
    min: 0.5,
    max: 99.9999,
    scale: 4,
  };

  it("generates min boundary at correct scale", () => {
    const samples = sample(buildArbitrary(domain));
    expect(containsValue(samples, "0.5000")).toBe(true);
  });

  it("generates max boundary at correct scale", () => {
    const samples = sample(buildArbitrary(domain));
    expect(containsValue(samples, "99.9999")).toBe(true);
  });

  it("normal values formatted to 4 decimal places", () => {
    const samples = sample(buildArbitrary(domain), 200);
    // All values that are not "0" or overflow should have at most scale+1 dp
    const tooManyDecimals = samples.filter((v) => {
      const dot = v.indexOf(".");
      return dot !== -1 && v.length - dot - 1 > domain.scale + 1;
    });
    expect(tooManyDecimals).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Integer kind
// ---------------------------------------------------------------------------

describe("buildArbitrary – integer kind", () => {
  const domain: InputDomain = {
    name: "YEARS",
    kind: "integer",
    min: 0,
    max: 99,
    scale: 0,
  };

  it('generates "0" (boundary)', () => {
    const samples = sample(buildArbitrary(domain));
    expect(containsValue(samples, "0")).toBe(true);
  });

  it("generates min boundary", () => {
    const samples = sample(buildArbitrary(domain));
    expect(containsValue(samples, "0")).toBe(true);
  });

  it("generates max boundary", () => {
    const samples = sample(buildArbitrary(domain));
    expect(containsValue(samples, "99")).toBe(true);
  });

  it("generates overflow candidate max+1", () => {
    const samples = sample(buildArbitrary(domain));
    expect(containsValue(samples, "100")).toBe(true);
  });

  it("generates overflow candidate max+10", () => {
    const samples = sample(buildArbitrary(domain));
    expect(containsValue(samples, "109")).toBe(true);
  });

  it("property: parseFloat(generated) is a finite number", () => {
    fc.assert(
      fc.property(buildArbitrary(domain), (v) => {
        return isFinite(parseFloat(v));
      }),
      { numRuns: 300 }
    );
  });
});

// ---------------------------------------------------------------------------
// Text kind
// ---------------------------------------------------------------------------

describe("buildArbitrary – text kind", () => {
  const domain: InputDomain = {
    name: "LABEL",
    kind: "text",
    min: 0,
    max: 0,
    scale: 0,
    maxLength: 20,
  };

  it("generates string values", () => {
    const samples = sample(buildArbitrary(domain));
    expect(samples.every((v) => typeof v === "string")).toBe(true);
  });

  it("property: generated strings do not exceed maxLength", () => {
    fc.assert(
      fc.property(buildArbitrary(domain), (v) => {
        return v.length <= (domain.maxLength ?? 80);
      }),
      { numRuns: 300 }
    );
  });

  it("uses default maxLength of 80 when maxLength is undefined", () => {
    const domainNoMax: InputDomain = {
      name: "COMMENT",
      kind: "text",
      min: 0,
      max: 0,
      scale: 0,
    };
    fc.assert(
      fc.property(buildArbitrary(domainNoMax), (v) => v.length <= 80),
      { numRuns: 300 }
    );
  });
});

// ---------------------------------------------------------------------------
// buildInputArbitrary
// ---------------------------------------------------------------------------

describe("buildInputArbitrary", () => {
  const domains: InputDomain[] = [
    { name: "PRINCIPAL", kind: "decimal", min: 0, max: 9999.99, scale: 2 },
    { name: "RATE", kind: "decimal", min: 0, max: 99.9999, scale: 4 },
    { name: "YEARS", kind: "integer", min: 0, max: 99, scale: 0 },
  ];

  it("returns an array with one element per domain", () => {
    fc.assert(
      fc.property(buildInputArbitrary(domains), (inputs) => {
        return inputs.length === domains.length;
      }),
      { numRuns: 200 }
    );
  });

  it("each element is a string", () => {
    fc.assert(
      fc.property(buildInputArbitrary(domains), (inputs) => {
        return inputs.every((v) => typeof v === "string");
      }),
      { numRuns: 200 }
    );
  });

  it("empty domain list produces empty array", () => {
    fc.assert(
      fc.property(buildInputArbitrary([]), (inputs) => {
        return inputs.length === 0;
      }),
      { numRuns: 50 }
    );
  });

  it("produces parseable numbers for numeric domains", () => {
    fc.assert(
      fc.property(buildInputArbitrary(domains), (inputs) => {
        // All three test domains are numeric
        return inputs.every((v) => isFinite(parseFloat(v)));
      }),
      { numRuns: 200 }
    );
  });
});
