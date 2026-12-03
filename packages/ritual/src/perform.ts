/**
 * Core ritual runner: differential property-based testing between a compiled
 * COBOL binary and a TypeScript module.
 *
 * **Validates: Requirements 4.2, 4.3, 4.4**
 */

import * as fc from "fast-check";
import { execute } from "@necromancer/oracle";
import type { ExecuteResult } from "@necromancer/oracle";
import { isNonTermination } from "@necromancer/decimal";
import { buildInputArbitrary } from "./arbitraries.js";
import type { RitualEvent, RitualOptions, RitualResult } from "./index.js";

/** Property name for the "no crash or timeout" candle. */
const NO_CRASH_PROPERTY = "no-crash-or-timeout";

/** How many COBOL processes the pre-warm phase runs at once. */
const PREWARM_CONCURRENCY = 4;

type TsOutcome =
  | { kind: "ok"; lines: string[] }
  | { kind: "hang" }
  | { kind: "error"; message: string };

function runTs(tsModule: (input: string[]) => string[], input: string[]): TsOutcome {
  try {
    return { kind: "ok", lines: tsModule(input) };
  } catch (err) {
    if (isNonTermination(err)) return { kind: "hang" };
    return { kind: "error", message: String(err) };
  }
}

function describeTs(outcome: TsOutcome): string[] {
  switch (outcome.kind) {
    case "ok":
      return outcome.lines;
    case "hang":
      return ["[non-termination modelled]"];
    case "error":
      return [`[ts error: ${outcome.message}]`];
  }
}

function describeCobol(res: ExecuteResult): string[] {
  if (res.timedOut) return ["[timed out]"];
  if (res.exitCode !== 0) return [`[exit code ${res.exitCode}]`, ...res.stdout];
  return res.stdout;
}

/**
 * Run differential property-based testing between a compiled COBOL binary
 * and a TypeScript module. Emits RitualEvents as it progresses.
 *
 * Steps:
 * 1. Pre-warm: generate the run inputs from a fixed seed and execute COBOL on
 *    them in parallel. Results are memoised, so every property (which reuses
 *    the same seed, hence the same inputs) reads from the cache. This keeps
 *    timeouts (2 s each) from being paid once per property.
 * 2. "no-crash-or-timeout": COBOL and TypeScript must agree on termination.
 *    COBOL finishing normally needs TypeScript to return; COBOL timing out
 *    needs TypeScript to throw NonTerminationError.
 * 3. One property per output line: COBOL line === TypeScript line.
 * 4. Emit `complete` with totals.
 */
export async function perform(
  opts: RitualOptions,
  onEvent: (e: RitualEvent) => void
): Promise<RitualResult> {
  const { binaryPath, tsModule, inputs, numRuns, signal } = opts;
  const seed = opts.seed ?? Date.now() | 0;

  const inputArb = buildInputArbitrary(inputs);
  const cache = new Map<string, Promise<ExecuteResult>>();
  const cobol = (input: string[]): Promise<ExecuteResult> => {
    const key = JSON.stringify(input);
    let hit = cache.get(key);
    if (!hit) {
      hit = execute(binaryPath, input);
      cache.set(key, hit);
    }
    return hit;
  };

  const runInputs = fc.sample(inputArb, { seed, numRuns });

  // Probe: output line count from the first input that terminates normally.
  // A hanging input (e.g. INTEREST with YEARS = 99) prints nothing, so it
  // cannot tell us how many output-line candles there are.
  let outputLineCount = 0;
  for (const input of runInputs) {
    if (signal?.aborted) break;
    try {
      const res = await cobol(input);
      if (!res.timedOut && res.exitCode === 0) {
        outputLineCount = res.stdout.length;
        break;
      }
    } catch {
      // the no-crash property will report it
    }
  }

  const propertyCount = 1 + outputLineCount;
  const total = numRuns * propertyCount;
  let progress = 0;
  const tick = (): void => {
    progress = Math.min(progress + 1, total);
    onEvent({ type: "progress", run: progress, total });
  };

  // Step 1: pre-warm the COBOL cache; each finished input counts as one
  // no-crash run for progress purposes.
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < runInputs.length && !signal?.aborted) {
      const input = runInputs[next++];
      if (input) {
        await cobol(input).catch(() => undefined);
        tick();
      }
    }
  };
  await Promise.all(Array.from({ length: PREWARM_CONCURRENCY }, worker));

  let hauntings = 0;
  const report = async (property: string, input: string[]): Promise<void> => {
    hauntings++;
    let cobolOut: string[];
    try {
      cobolOut = describeCobol(await cobol(input));
    } catch {
      cobolOut = ["[execution error]"];
    }
    onEvent({ type: "candle-failed", property });
    onEvent({
      type: "haunting",
      property,
      input,
      cobol: cobolOut,
      ts: describeTs(runTs(tsModule, input)),
    });
  };

  const check = async (
    property: string,
    predicate: (input: string[]) => Promise<boolean>,
    countsProgress: boolean
  ): Promise<void> => {
    if (signal?.aborted) return;
    const result = await fc.check(
      fc.asyncProperty(inputArb, async (input) => {
        const ok = await predicate(input);
        if (countsProgress) tick();
        return ok;
      }),
      { numRuns, seed, verbose: false }
    );
    if (result.failed) {
      const shrunk = (result.counterexample as [string[]] | null)?.[0] ?? [];
      await report(property, shrunk);
    } else {
      onEvent({ type: "candle-lit", property });
    }
  };

  // Step 2: termination agreement.
  await check(
    NO_CRASH_PROPERTY,
    async (input) => {
      const res = await cobol(input);
      const ts = runTs(tsModule, input);
      if (res.timedOut) return ts.kind === "hang";
      if (res.exitCode !== 0) return false;
      return ts.kind === "ok";
    },
    false
  );

  // Step 3: per-output-line equality.
  for (let lineIdx = 0; lineIdx < outputLineCount; lineIdx++) {
    await check(
      `output-line-${lineIdx}`,
      async (input) => {
        const res = await cobol(input);
        // Crashes and timeouts are covered by the no-crash property.
        if (res.timedOut || res.exitCode !== 0) return true;
        const ts = runTs(tsModule, input);
        if (ts.kind !== "ok") return false;
        return res.stdout[lineIdx] === ts.lines[lineIdx];
      },
      true
    );
  }

  const runs = numRuns * propertyCount;
  onEvent({ type: "complete", runs, hauntings });

  return { runs, hauntings, passed: hauntings === 0 };
}
