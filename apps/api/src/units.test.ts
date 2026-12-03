import { describe, it, expect } from "vitest";
import { NonTerminationError, isNonTermination } from "@necromancer/decimal";
import { DEMOS } from "@necromancer/resurrected";
import { checkSupportedSubset } from "./subset.js";
import { loadTsModule } from "./tsModule.js";
import { renderSpecMarkdown, renderEquivalenceTest } from "./exportZip.js";

describe("checkSupportedSubset", () => {
  it("accepts the three demo programs", () => {
    for (const demo of DEMOS) expect(checkSupportedSubset(demo.cobolSource)).toEqual([]);
  });

  it("ignores forbidden words inside comments, strings and hyphenated names", () => {
    const source = [
      '       *> we never CALL anything here',
      '           DISPLAY "CALL SYSTEM OPEN"',
      "           MOVE 1 TO WS-CALL-COUNT",
      "           ADD 1 TO OPEN-ITEMS",
    ].join("\n");
    expect(checkSupportedSubset(source)).toEqual([]);
  });

  it("flags CALL, file I/O and environment access with line numbers", () => {
    const source = [
      "       FILE-CONTROL.",
      "           SELECT IN-FILE ASSIGN TO '/proc/1/environ'.",
      '           call "SYSTEM" using CMD',
      '           ACCEPT WS-X FROM ENVIRONMENT "AWS_SECRET_ACCESS_KEY"',
    ].join("\n");
    const errors = checkSupportedSubset(source);
    expect(errors.map((e) => e.line)).toEqual([2, 2, 3, 4]);
  });
});

describe("loadTsModule", () => {
  it("runs typed TypeScript that uses the decimal helpers", () => {
    const run = loadTsModule(`
      import { Decimal, roundHalfAwayFromZero } from "@necromancer/decimal";
      import type { ProgramSpec } from "@necromancer/llm";
      export function run(input: string[]): string[] {
        const v: Decimal = roundHalfAwayFromZero(new Decimal(input[0] ?? "0"), 2);
        return ["VALUE " + v.toFixed(2)];
      }
    `);
    expect(run(["1.005"])).toEqual(["VALUE 1.01"]);
  });

  it("refuses imports other than @necromancer/decimal", () => {
    expect(() =>
      loadTsModule(`import { readFileSync } from "node:fs"; export function run() { return [readFileSync("/etc/passwd", "utf8")]; }`),
    ).toThrow(/may not import "node:fs"/);
  });

  it("has no access to process or eval", () => {
    const run = loadTsModule(`export function run(): string[] { return [typeof process, typeof require]; }`);
    expect(run([])).toEqual(["undefined", "function"]);
    const evil = loadTsModule(`export function run(): string[] { return [eval("1+1")]; }`);
    expect(() => evil([])).toThrow();
  });

  it("turns a runaway loop into NonTerminationError", () => {
    const run = loadTsModule(`export function run(): string[] { for (;;) {} }`);
    let caught: unknown;
    try {
      run([]);
    } catch (err) {
      caught = err;
    }
    expect(isNonTermination(caught)).toBe(true);
  }, 10_000);

  it("passes through NonTerminationError thrown by the module", () => {
    const run = loadTsModule(`
      import { NonTerminationError } from "@necromancer/decimal";
      export function run(): string[] { throw new NonTerminationError("wraps"); }
    `);
    expect(() => run([])).toThrow(NonTerminationError);
  });
});

describe("export rendering", () => {
  const spec = DEMOS[0]!.spec;

  it("renders the spec as Markdown with line-linked rules", () => {
    const md = renderSpecMarkdown(spec);
    expect(md).toContain("# INTEREST");
    expect(md).toContain("## Business rules");
    expect(md).toMatch(/COBOL lines \d+/);
  });

  it("generates a real differential test, not a placeholder", () => {
    const test = renderEquivalenceTest(spec);
    expect(test).toContain('execFileSync("cobc"');
    expect(test).toContain("numRuns: 200");
    expect(test).toContain('from "./interest.js"');
    expect(test).not.toContain("TODO");
  });
});
