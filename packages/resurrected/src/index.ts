import { readFileSync } from "node:fs";
import type { ProgramSpec } from "@necromancer/llm";

export type { ProgramSpec };

export type ResurrectedProgram = {
  name: string;
  cobolSource: string;
  spec: ProgramSpec;
  tsModule: string;
  run: (input: string[]) => string[];
};

// Individual module re-exports (spec + run)
export * as interestModule from "./interest.js";
export * as payrollModule from "./payroll.js";
export * as loanchkModule from "./loanchk.js";

import { spec as interestSpec, run as interestRun } from "./interest.js";
import { spec as payrollSpec, run as payrollRun } from "./payroll.js";
import { spec as loanchkSpec, run as loanchkRun } from "./loanchk.js";

/**
 * Reads a file relative to this module. The paths work from both `src/` and
 * `dist/`, because each is one level below the package root.
 */
function readSource(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8");
}

/** Precomputed resurrection of INTEREST.cbl */
export const INTEREST: ResurrectedProgram = {
  name: "INTEREST",
  cobolSource: readSource("../../../samples/cobol/INTEREST.cbl"),
  spec: interestSpec,
  tsModule: readSource("../src/interest.ts"),
  run: interestRun,
};

/** Precomputed resurrection of PAYROLL.cbl */
export const PAYROLL: ResurrectedProgram = {
  name: "PAYROLL",
  cobolSource: readSource("../../../samples/cobol/PAYROLL.cbl"),
  spec: payrollSpec,
  tsModule: readSource("../src/payroll.ts"),
  run: payrollRun,
};

/** Precomputed resurrection of LOANCHK.cbl */
export const LOANCHK: ResurrectedProgram = {
  name: "LOANCHK",
  cobolSource: readSource("../../../samples/cobol/LOANCHK.cbl"),
  spec: loanchkSpec,
  tsModule: readSource("../src/loanchk.ts"),
  run: loanchkRun,
};

export const DEMOS: ResurrectedProgram[] = [INTEREST, PAYROLL, LOANCHK];
