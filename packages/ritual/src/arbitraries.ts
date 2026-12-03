/**
 * Build fast-check arbitraries from InputDomain descriptions.
 *
 * Each arbitrary produces string values suitable as stdin lines for COBOL
 * programs: decimal/integer kinds are biased toward boundaries (0, min, max),
 * overflow candidates (max+1, max+10), and values with extra decimal places
 * (scale+1 digits) to trigger COBOL truncation behaviour.
 *
 * **Validates: Requirements 4.1**
 */

import * as fc from "fast-check";
import type { InputDomain } from "@necromancer/llm";

/**
 * Returns a fast-check arbitrary that generates a string line for the given
 * InputDomain.
 *
 * - `decimal`: biased toward 0, min, max, overflow candidates (max+1, max+10),
 *   values with scale+1 decimals (truncation traps), and random values in range.
 * - `integer`: same boundary strategy but formatted as whole numbers.
 * - `text`: strings up to `maxLength` characters (default 80).
 */
export function buildArbitrary(domain: InputDomain): fc.Arbitrary<string> {
  switch (domain.kind) {
    case "decimal":
      return buildDecimalArbitrary(domain);
    case "integer":
      return buildIntegerArbitrary(domain);
    case "text":
      return buildTextArbitrary(domain);
  }
}

/**
 * Build an arbitrary for a full input set (all domains) → string[].
 * Generates one string per domain in order.
 */
export function buildInputArbitrary(
  domains: InputDomain[]
): fc.Arbitrary<string[]> {
  if (domains.length === 0) {
    return fc.constant([]);
  }
  // fc.tuple returns a fixed-length tuple; map to plain array
  return (fc.tuple as (...arbs: fc.Arbitrary<string>[]) => fc.Arbitrary<string[]>)(
    ...domains.map(buildArbitrary)
  ).map((arr) => Array.from(arr));
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

function buildDecimalArbitrary(domain: InputDomain): fc.Arbitrary<string> {
  const { min, max, scale } = domain;

  // fc.float only accepts 32-bit float bounds; use fc.double for full precision.
  // "Extra decimal" arbitrary: pick a random double in range then format with
  // scale+1 digits to trigger COBOL truncation on input assignment.
  const extraDecimalArb = fc
    .double({ min, max, noNaN: true })
    .map((v) => v.toFixed(scale + 1));

  // Normal range: random double formatted to the declared number of decimal places.
  const normalArb = fc
    .double({ min, max, noNaN: true })
    .map((v) => v.toFixed(scale));

  return fc.oneof(
    { weight: 2, arbitrary: fc.constant("0") },
    { weight: 2, arbitrary: fc.constant(min.toFixed(scale)) },
    { weight: 2, arbitrary: fc.constant(max.toFixed(scale)) },
    { weight: 1, arbitrary: fc.constant((max + 1).toFixed(scale)) },
    { weight: 1, arbitrary: fc.constant((max + 10).toFixed(scale)) },
    { weight: 1, arbitrary: extraDecimalArb },
    { weight: 3, arbitrary: normalArb }
  );
}

function buildIntegerArbitrary(domain: InputDomain): fc.Arbitrary<string> {
  const { min, max } = domain;

  // Normal range: random double in [min, max] formatted as whole number.
  const normalArb = fc
    .double({ min, max, noNaN: true })
    .map((v) => v.toFixed(0));

  // "Extra decimal" for integer: produce one decimal place (triggers COBOL
  // truncation just as for the decimal kind).
  const extraDecimalArb = fc
    .double({ min, max, noNaN: true })
    .map((v) => v.toFixed(1));

  return fc.oneof(
    { weight: 2, arbitrary: fc.constant("0") },
    { weight: 2, arbitrary: fc.constant(min.toFixed(0)) },
    { weight: 2, arbitrary: fc.constant(max.toFixed(0)) },
    { weight: 1, arbitrary: fc.constant((max + 1).toFixed(0)) },
    { weight: 1, arbitrary: fc.constant((max + 10).toFixed(0)) },
    { weight: 1, arbitrary: extraDecimalArb },
    { weight: 3, arbitrary: normalArb }
  );
}

function buildTextArbitrary(domain: InputDomain): fc.Arbitrary<string> {
  return fc.string({ maxLength: domain.maxLength ?? 80 });
}
