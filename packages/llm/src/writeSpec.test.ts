import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { extractJson, SpecParseError, createNecromancer } from "./necromancer.js";
import { ProgramSpecSchema } from "./schemas.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// extractJson helper
// ---------------------------------------------------------------------------

describe("extractJson", () => {
  it("returns plain JSON unchanged", () => {
    const input = '{"name":"TEST","description":"d","inputs":[],"outputs":[],"businessRules":[],"numericEdgeCases":[]}';
    expect(extractJson(input)).toBe(input);
  });

  it("strips ```json ... ``` fences", () => {
    const inner = '{"name":"X"}';
    const fenced = "```json\n" + inner + "\n```";
    expect(extractJson(fenced)).toBe(inner);
  });

  it("strips plain ``` ... ``` fences", () => {
    const inner = '{"name":"X"}';
    const fenced = "```\n" + inner + "\n```";
    expect(extractJson(fenced)).toBe(inner);
  });

  it("extracts JSON embedded in surrounding text", () => {
    const json = '{"name":"Y","x":1}';
    const text = `Here is the result:\n${json}\nHope that helps.`;
    expect(extractJson(text)).toBe(json);
  });
});

// ---------------------------------------------------------------------------
// ProgramSpecSchema Zod validation
// ---------------------------------------------------------------------------

const validSpec = {
  name: "INTEREST",
  description: "Compound interest calculator",
  inputs: [
    { name: "PRINCIPAL", kind: "decimal", min: 0, max: 999999999.99, scale: 2 },
    { name: "RATE", kind: "decimal", min: 0, max: 99.9999, scale: 4 },
    { name: "YEARS", kind: "integer", min: 0, max: 99, scale: 0 },
  ],
  outputs: [
    { name: "BALANCE", description: "Final balance after compound interest", picClause: "Z(10)9.99" },
    { name: "INTEREST", description: "Total interest earned", picClause: "Z(10)9.99" },
  ],
  businessRules: [
    {
      description: "Each year, interest = balance * rate / 100 (ROUNDED)",
      cobolLines: [30, 31, 32],
    },
  ],
  numericEdgeCases: [
    "Principal 1000.005 truncates to 1000.00 on assignment to PIC 9(9)V99",
  ],
};

describe("ProgramSpecSchema", () => {
  it("accepts a valid spec", () => {
    expect(() => ProgramSpecSchema.parse(validSpec)).not.toThrow();
  });

  it("infers correct types on a valid spec", () => {
    const spec = ProgramSpecSchema.parse(validSpec);
    expect(spec.name).toBe("INTEREST");
    expect(spec.inputs[0]?.kind).toBe("decimal");
    expect(spec.outputs[0]?.name).toBe("BALANCE");
    expect(spec.businessRules[0]?.cobolLines).toEqual([30, 31, 32]);
  });

  it("throws when name is missing", () => {
    const { name: _name, ...rest } = validSpec;
    expect(() => ProgramSpecSchema.parse(rest)).toThrow();
  });

  it("throws when inputs entry has invalid kind", () => {
    const bad = {
      ...validSpec,
      inputs: [{ name: "X", kind: "float", min: 0, max: 1, scale: 2 }],
    };
    expect(() => ProgramSpecSchema.parse(bad)).toThrow();
  });

  it("throws when businessRules is missing", () => {
    const { businessRules: _br, ...rest } = validSpec;
    expect(() => ProgramSpecSchema.parse(rest)).toThrow();
  });

  it("accepts optional maxLength on text inputs", () => {
    const spec = ProgramSpecSchema.parse({
      ...validSpec,
      inputs: [
        { name: "WS-IN", kind: "text", min: 0, max: 0, scale: 0, maxLength: 20 },
      ],
    });
    expect(spec.inputs[0]?.maxLength).toBe(20);
  });

  it("accepts missing maxLength on non-text inputs", () => {
    const spec = ProgramSpecSchema.parse(validSpec);
    expect(spec.inputs[0]?.maxLength).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// SpecParseError
// ---------------------------------------------------------------------------

describe("SpecParseError", () => {
  it("carries the raw response and cause", () => {
    const cause = new SyntaxError("bad json");
    const err = new SpecParseError("parse failed", "<raw>", cause);
    expect(err.name).toBe("SpecParseError");
    expect(err.message).toBe("parse failed");
    expect(err.raw).toBe("<raw>");
    expect(err.cause).toBe(cause);
  });
});

// ---------------------------------------------------------------------------
// Integration test (skipped unless BEDROCK_INTEGRATION_TEST=1)
// ---------------------------------------------------------------------------

const RUN_INTEGRATION = process.env["BEDROCK_INTEGRATION_TEST"] === "1";

describe.skipIf(!RUN_INTEGRATION)("writeSpec integration (live Bedrock)", () => {
  it(
    "produces a valid ProgramSpec for INTEREST.cbl",
    async () => {
      const source = readFileSync(
        resolve(__dirname, "../../../samples/cobol/INTEREST.cbl"),
        "utf-8",
      );
      const necromancer = createNecromancer();
      const spec = await necromancer.writeSpec(source);

      // Schema must pass (createNecromancer already validates, but be explicit)
      ProgramSpecSchema.parse(spec);

      expect(spec.name).toBeTruthy();
      expect(spec.inputs.length).toBeGreaterThanOrEqual(3); // principal, rate, years
      expect(spec.outputs.length).toBeGreaterThanOrEqual(2); // balance, interest
      expect(spec.businessRules.length).toBeGreaterThanOrEqual(1);

      // Every input must have cobolLines referencing real line numbers (> 0)
      for (const rule of spec.businessRules) {
        expect(rule.cobolLines.length).toBeGreaterThan(0);
        for (const line of rule.cobolLines) {
          expect(line).toBeGreaterThan(0);
        }
      }

      // Input domains must be sensible
      for (const input of spec.inputs) {
        expect(["decimal", "integer", "text"]).toContain(input.kind);
        expect(input.scale).toBeGreaterThanOrEqual(0);
      }
    },
    30_000,
  );
});
