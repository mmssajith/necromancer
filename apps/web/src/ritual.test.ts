import { describe, it, expect } from "vitest";
import type { RitualEvent } from "@necromancer/ritual";
import { initialRitual, ritualReducer, candleLabel, type RitualState } from "./ritual.js";

const outputs = ["BALANCE", "INTEREST"];
const reduce = ritualReducer(outputs);

function play(events: RitualEvent[]): RitualState {
  return events.reduce<RitualState>(
    (state, event) => reduce(state, { type: "event", event }),
    reduce(initialRitual(outputs), { type: "start" }),
  );
}

describe("ritual reducer", () => {
  it("names candles after the spec outputs", () => {
    expect(initialRitual(outputs).candles.map((c) => c.label)).toEqual(["Terminates alike", "BALANCE", "INTEREST"]);
    expect(candleLabel("output-line-5", outputs)).toBe("Output line 6");
  });

  it("burns exactly one candle at a time, in order", () => {
    const started = play([]);
    expect(started.candles.map((c) => c.status)).toEqual(["burning", "waiting", "waiting"]);
    const next = play([{ type: "candle-lit", property: "no-crash-or-timeout" }]);
    expect(next.candles.map((c) => c.status)).toEqual(["lit", "burning", "waiting"]);
  });

  it("records hauntings with their labels and completes", () => {
    const state = play([
      { type: "progress", run: 300, total: 600 },
      { type: "candle-lit", property: "no-crash-or-timeout" },
      { type: "candle-failed", property: "output-line-0" },
      { type: "haunting", property: "output-line-0", input: ["1000.005", "5", "10"], cobol: ["BALANCE 1628.91"], ts: ["BALANCE 1628.92"] },
      { type: "candle-lit", property: "output-line-1" },
      { type: "complete", runs: 600, hauntings: 1 },
    ]);
    expect(state.phase).toBe("complete");
    expect(state.candles.map((c) => c.status)).toEqual(["lit", "failed", "lit"]);
    expect(state.hauntings).toHaveLength(1);
    expect(state.hauntings[0]?.label).toBe("BALANCE");
    expect(state.runs).toBe(600);
    expect(state.progress).toEqual({ run: 600, total: 600 });
  });
});
