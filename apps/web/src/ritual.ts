import type { RitualEvent } from "@necromancer/ritual";

export const NO_CRASH_PROPERTY = "no-crash-or-timeout";

export type CandleStatus = "waiting" | "burning" | "lit" | "failed";

export interface Candle {
  property: string;
  label: string;
  status: CandleStatus;
}

export interface Haunting {
  property: string;
  label: string;
  input: string[];
  cobol: string[];
  ts: string[];
}

export interface RitualState {
  phase: "idle" | "running" | "complete" | "error";
  candles: Candle[];
  hauntings: Haunting[];
  progress: { run: number; total: number };
  runs: number;
  error?: string;
}

/** Candle labels come from the spec's outputs, e.g. "output-line-0" → "BALANCE". */
export function candleLabel(property: string, outputNames: string[]): string {
  if (property === NO_CRASH_PROPERTY) return "Terminates alike";
  const match = /^output-line-(\d+)$/.exec(property);
  if (!match) return property;
  const index = Number(match[1]);
  return outputNames[index] ?? `Output line ${index + 1}`;
}

/**
 * The runner checks properties in a fixed order: termination first, then each
 * output line. Candles are known up front from the spec, so the row is stable
 * while the ritual runs.
 */
export function initialRitual(outputNames: string[]): RitualState {
  const properties = [NO_CRASH_PROPERTY, ...outputNames.map((_, i) => `output-line-${i}`)];
  return {
    phase: "idle",
    candles: properties.map((property) => ({
      property,
      label: candleLabel(property, outputNames),
      status: "waiting",
    })),
    hauntings: [],
    progress: { run: 0, total: 0 },
    runs: 0,
  };
}

/** Exactly one candle burns: the first one without a verdict. */
function markBurning(candles: Candle[]): Candle[] {
  let found = false;
  return candles.map((c) => {
    if (c.status === "lit" || c.status === "failed") return c;
    if (!found) {
      found = true;
      return { ...c, status: "burning" };
    }
    return { ...c, status: "waiting" };
  });
}

function setVerdict(candles: Candle[], property: string, status: "lit" | "failed", outputNames: string[]): Candle[] {
  const exists = candles.some((c) => c.property === property);
  const next = exists
    ? candles.map((c) => (c.property === property ? { ...c, status } : c))
    : [...candles, { property, label: candleLabel(property, outputNames), status }];
  return markBurning(next);
}

export type RitualAction =
  | { type: "start" }
  | { type: "event"; event: RitualEvent }
  | { type: "error"; message: string };

export function ritualReducer(outputNames: string[]) {
  return (state: RitualState, action: RitualAction): RitualState => {
    switch (action.type) {
      case "start":
        return { ...initialRitual(outputNames), phase: "running", candles: markBurning(initialRitual(outputNames).candles) };
      case "error":
        return { ...state, phase: "error", error: action.message };
      case "event": {
        const e = action.event;
        switch (e.type) {
          case "progress":
            return { ...state, progress: { run: e.run, total: e.total } };
          case "candle-lit":
            return { ...state, candles: setVerdict(state.candles, e.property, "lit", outputNames) };
          case "candle-failed":
            return { ...state, candles: setVerdict(state.candles, e.property, "failed", outputNames) };
          case "haunting":
            return {
              ...state,
              hauntings: [
                ...state.hauntings,
                { property: e.property, label: candleLabel(e.property, outputNames), input: e.input, cobol: e.cobol, ts: e.ts },
              ],
            };
          case "complete":
            return {
              ...state,
              phase: "complete",
              runs: e.runs,
              progress: { run: state.progress.total || e.runs, total: state.progress.total || e.runs },
              // Candles that never got a verdict (e.g. no output lines) stop burning.
              candles: state.candles.map((c) => (c.status === "burning" || c.status === "waiting" ? { ...c, status: "waiting" } : c)),
            };
        }
      }
    }
    return state;
  };
}

export const STATUS_TEXT: Record<CandleStatus, string> = {
  waiting: "Waiting",
  burning: "Testing…",
  lit: "Passed",
  failed: "Haunted",
};
