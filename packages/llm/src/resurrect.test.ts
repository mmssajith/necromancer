import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractTypeScript,
  typeCheckModule,
  ResurrectionError,
  createNecromancer,
} from "./necromancer.js";
import type { ProgramSpec } from "./schemas.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// extractTypeScript
// ---------------------------------------------------------------------------

describe("extractTypeScript", () => {
  it("returns plain TypeScript unchanged (no fences)", () => {
    const code = `import { Decimal } from "@necromancer/decimal";\nexport function run(input: string[]): string[] { return []; }`;
    expect(extractTypeScript(code)).toBe(code);
  });

  it("strips ```typescript ... ``` fences", () => {
    const inner = `export function run(input: string[]): string[] { return []; }`;
    const fenced = "```typescript\n" + inner + "\n```";
    expect(extractTypeScript(fenced)).toBe(inner);
  });

  it("strips ```ts ... ``` fences", () => {
    const inner = `export function run(input: string[]): string[] { return []; }`;
    const fenced = "```ts\n" + inner + "\n```";
    expect(extractTypeScript(fenced)).toBe(inner);
  });

  it("strips plain ``` ... ``` fences", () => {
    const inner = `export function run(input: string[]): string[] { return []; }`;
    const fenced = "```\n" + inner + "\n```";
    expect(extractTypeScript(fenced)).toBe(inner);
  });

  it("trims surrounding whitespace when no fences present", () => {
    const code = `  export function run(input: string[]): string[] { return []; }  `;
    expect(extractTypeScript(code)).toBe(code.trim());
  });

  it("handles response with explanation text before fences", () => {
    const inner = `export function run(input: string[]): string[] { return []; }`;
    const response = `Here is the TypeScript module:\n\`\`\`typescript\n${inner}\n\`\`\`\nHope that helps.`;
    expect(extractTypeScript(response)).toBe(inner);
  });
});

// ---------------------------------------------------------------------------
// typeCheckModule (using real tsc)
// ---------------------------------------------------------------------------

describe("typeCheckModule", () => {
  it("returns ok:true for valid TypeScript", async () => {
    const validTs = `
import { Decimal, truncateToScale, roundHalfAwayFromZero, fitToPic, numval } from "@necromancer/decimal";

export function run(input: string[]): string[] {
  const principal = numval(input[0] ?? "0");
  const rate = numval(input[1] ?? "0");
  const years = parseInt(input[2] ?? "0", 10);

  let balance = truncateToScale(principal, 2);

  for (let i = 0; i < years; i++) {
    const interest = roundHalfAwayFromZero(
      balance.mul(rate).div(new Decimal(100)),
      2
    );
    balance = truncateToScale(balance.plus(interest), 2);
  }

  const totalInterest = truncateToScale(balance.minus(principal), 2);

  return [
    balance.toFixed(2),
    totalInterest.toFixed(2),
  ];
}
`;
    const result = await typeCheckModule(validTs);
    expect(result.ok).toBe(true);
  }, 30_000);

  it("returns ok:false with errors for invalid TypeScript", async () => {
    const invalidTs = `
export function run(input: string[]): string[] {
  const x: number = "this is not a number";
  return [x];
}
`;
    const result = await typeCheckModule(invalidTs);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThan(0);
    }
  }, 30_000);

  it("returns ok:false for code that uses wrong import", async () => {
    const badImportTs = `
import { nonExistentHelper } from "@necromancer/decimal";

export function run(input: string[]): string[] {
  return [nonExistentHelper("test")];
}
`;
    const result = await typeCheckModule(badImportTs);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThan(0);
    }
  }, 30_000);

  it("returns ok:false for missing run export", async () => {
    // Missing the required `run` export — tsc should still pass (tsc doesn't
    // enforce shape), but referencing an undefined symbol will fail.
    const missingSymbol = `
export function notRun(input: string[]): string[] {
  const x: string = undeclaredVariable;
  return [x];
}
`;
    const result = await typeCheckModule(missingSymbol);
    expect(result.ok).toBe(false);
  }, 30_000);
});

// ---------------------------------------------------------------------------
// ResurrectionError
// ---------------------------------------------------------------------------

describe("ResurrectionError", () => {
  it("carries typeErrors and cause", () => {
    const cause = new Error("tsc failed");
    const err = new ResurrectionError("type check failed", "error TS2322: ...", cause);
    expect(err.name).toBe("ResurrectionError");
    expect(err.message).toBe("type check failed");
    expect(err.typeErrors).toBe("error TS2322: ...");
    expect(err.cause).toBe(cause);
  });
});

// ---------------------------------------------------------------------------
// Integration test (skipped unless BEDROCK_INTEGRATION_TEST=1)
// ---------------------------------------------------------------------------

const RUN_INTEGRATION = process.env["BEDROCK_INTEGRATION_TEST"] === "1";

describe.skipIf(!RUN_INTEGRATION)("resurrect integration (live Bedrock)", () => {
  it(
    "produces a type-checking TypeScript module for INTEREST.cbl",
    async () => {
      const source = readFileSync(
        resolve(__dirname, "../../../samples/cobol/INTEREST.cbl"),
        "utf-8",
      );

      const spec: ProgramSpec = {
        name: "INTEREST",
        description: "Compound interest calculator",
        inputs: [
          { name: "PRINCIPAL", kind: "decimal", min: 0, max: 999999999.99, scale: 2 },
          { name: "RATE", kind: "decimal", min: 0, max: 99.9999, scale: 4 },
          { name: "YEARS", kind: "integer", min: 0, max: 99, scale: 0 },
        ],
        outputs: [
          {
            name: "BALANCE",
            description: "Final balance after compound interest",
            picClause: "9(10)V99",
          },
          {
            name: "INTEREST",
            description: "Total interest earned",
            picClause: "9(10)V99",
          },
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

      const necromancer = createNecromancer();
      const tsSource = await necromancer.resurrect(source, spec);

      expect(typeof tsSource).toBe("string");
      expect(tsSource.length).toBeGreaterThan(0);

      // The returned source must already be type-valid (resurrect throws otherwise)
      const check = await typeCheckModule(tsSource);
      expect(check.ok).toBe(true);

      // Must export a run function shape (basic sanity)
      expect(tsSource).toContain("export function run");
      expect(tsSource).toContain("@necromancer/decimal");
    },
    120_000,
  );
});
