import type { InputDomain } from "@necromancer/llm";

export type { InputDomain };

export type RitualEvent =
  | { type: "progress"; run: number; total: number }
  | { type: "candle-lit"; property: string }
  | { type: "candle-failed"; property: string }
  | {
      type: "haunting";
      property: string;
      input: string[];
      cobol: string[];
      ts: string[];
    }
  | { type: "complete"; runs: number; hauntings: number };

export type RitualOptions = {
  binaryPath: string;
  /** TypeScript resurrection module: given stdin lines, returns stdout lines. */
  tsModule: (input: string[]) => string[];
  inputs: InputDomain[];
  numRuns: number;
  /** fast-check seed; the same seed is reused for every property. Defaults to Date.now(). */
  seed?: number;
  /** Stops the ritual early (e.g. the SSE client disconnected). */
  signal?: AbortSignal;
};

export type RitualResult = {
  runs: number;
  hauntings: number;
  passed: boolean;
};

export { perform } from "./perform.js";
