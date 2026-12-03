/**
 * Tests for the ritual perform() function.
 *
 * We mock @necromancer/oracle's execute() so the tests run without a real
 * COBOL binary, and verify the event sequence emitted by perform().
 *
 * **Validates: Requirements 4.2, 4.3, 4.4**
 */

import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import type { RitualEvent } from "./index.js";
import type { ExecuteResult } from "@necromancer/oracle";
import { NonTerminationError } from "@necromancer/decimal";

// ---------------------------------------------------------------------------
// Mock @necromancer/oracle before importing perform
// ---------------------------------------------------------------------------

vi.mock("@necromancer/oracle", () => ({
  execute: vi.fn(),
}));

// Import after the mock is in place.
import { perform } from "./perform.js";
import { execute } from "@necromancer/oracle";

const mockExecute = execute as unknown as Mock<Parameters<typeof execute>, ReturnType<typeof execute>>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeOracleResult(
  stdout: string[],
  exitCode = 0,
  timedOut = false
): ExecuteResult {
  return { stdout, exitCode, timedOut };
}

function collectEvents(events: RitualEvent[], type: RitualEvent["type"]) {
  return events.filter((e) => e.type === type);
}

// ---------------------------------------------------------------------------
// Pass case: COBOL and TS agree on every output line
// ---------------------------------------------------------------------------

describe("perform – all properties pass", () => {
  const inputs = [
    { name: "X", kind: "integer" as const, min: 0, max: 10, scale: 0 },
  ];

  // TS module that always returns the same two lines as the mock COBOL binary.
  const tsModule = (_input: string[]) => ["RESULT: 42", "STATUS: OK"];

  beforeEach(() => {
    // Every call to execute returns a consistent two-line result.
    mockExecute.mockResolvedValue(
      makeOracleResult(["RESULT: 42", "STATUS: OK"])
    );
  });

  it("resolves with passed=true and zero hauntings", async () => {
    const result = await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 10 },
      () => {}
    );

    expect(result.passed).toBe(true);
    expect(result.hauntings).toBe(0);
  });

  it("emits progress events", async () => {
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    const progress = collectEvents(events, "progress");
    expect(progress.length).toBeGreaterThan(0);
    // Each progress event has run and total fields.
    for (const e of progress) {
      expect(e).toHaveProperty("run");
      expect(e).toHaveProperty("total");
    }
  });

  it("emits candle-lit for no-crash-or-timeout", async () => {
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    const lit = collectEvents(events, "candle-lit");
    const properties = lit.map((e) => (e as { property: string }).property);
    expect(properties).toContain("no-crash-or-timeout");
  });

  it("emits candle-lit for each output line", async () => {
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    const lit = collectEvents(events, "candle-lit");
    const properties = lit.map((e) => (e as { property: string }).property);
    expect(properties).toContain("output-line-0");
    expect(properties).toContain("output-line-1");
  });

  it("emits a single complete event at the end", async () => {
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    const completes = collectEvents(events, "complete");
    expect(completes).toHaveLength(1);
    const complete = completes[0] as { type: "complete"; runs: number; hauntings: number };
    expect(complete.hauntings).toBe(0);
    expect(complete.runs).toBeGreaterThan(0);
  });

  it("complete is the last event", async () => {
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    expect(events[events.length - 1]?.type).toBe("complete");
  });

  it("total runs equals numRuns * (properties checked)", async () => {
    const events: RitualEvent[] = [];
    const result = await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 10 },
      (e) => events.push(e)
    );

    // 1 no-crash property + 2 output-line properties = 3 properties × 10 runs each = 30
    expect(result.runs).toBe(30);
  });
});

// ---------------------------------------------------------------------------
// Fail case: COBOL and TS diverge on output-line-0
// ---------------------------------------------------------------------------

describe("perform – output diverges on line 0", () => {
  const inputs = [
    { name: "X", kind: "integer" as const, min: 0, max: 10, scale: 0 },
  ];

  // TS module always returns a different first line.
  const tsModule = (_input: string[]) => ["WRONG", "STATUS: OK"];

  beforeEach(() => {
    mockExecute.mockResolvedValue(
      makeOracleResult(["RESULT: 42", "STATUS: OK"])
    );
  });

  it("resolves with passed=false", async () => {
    const result = await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      () => {}
    );

    expect(result.passed).toBe(false);
    expect(result.hauntings).toBeGreaterThan(0);
  });

  it("emits candle-failed for output-line-0", async () => {
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    const failed = collectEvents(events, "candle-failed");
    const properties = failed.map((e) => (e as { property: string }).property);
    expect(properties).toContain("output-line-0");
  });

  it("emits a haunting event for output-line-0 with correct cobol/ts fields", async () => {
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    const hauntings = collectEvents(events, "haunting") as Array<{
      type: "haunting";
      property: string;
      input: string[];
      cobol: string[];
      ts: string[];
    }>;

    const h = hauntings.find((e) => e.property === "output-line-0");
    expect(h).toBeDefined();
    // The haunting must carry the shrunk counterexample
    expect(Array.isArray(h!.input)).toBe(true);
    expect(Array.isArray(h!.cobol)).toBe(true);
    expect(Array.isArray(h!.ts)).toBe(true);
  });

  it("emits candle-lit for output-line-1 (which agrees)", async () => {
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    const lit = collectEvents(events, "candle-lit");
    const properties = lit.map((e) => (e as { property: string }).property);
    expect(properties).toContain("output-line-1");
  });
});

// ---------------------------------------------------------------------------
// Timeout case: COBOL times out
// ---------------------------------------------------------------------------

describe("perform – COBOL binary times out", () => {
  const inputs = [
    { name: "X", kind: "integer" as const, min: 0, max: 10, scale: 0 },
  ];

  const tsModule = (_input: string[]) => [];

  beforeEach(() => {
    mockExecute.mockResolvedValue(
      makeOracleResult([], 1, /* timedOut */ true)
    );
  });

  it("counts the timeout as a haunting under no-crash-or-timeout", async () => {
    const events: RitualEvent[] = [];
    const result = await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    expect(result.passed).toBe(false);

    const failed = collectEvents(events, "candle-failed") as Array<{
      property: string;
    }>;
    expect(failed.some((e) => e.property === "no-crash-or-timeout")).toBe(true);
  });

  it("emits a haunting with [timed out] in the cobol field", async () => {
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    const hauntings = collectEvents(events, "haunting") as Array<{
      property: string;
      cobol: string[];
    }>;

    const h = hauntings.find((e) => e.property === "no-crash-or-timeout");
    expect(h).toBeDefined();
    expect(h!.cobol).toContain("[timed out]");
  });
});

describe("perform – COBOL hangs and TypeScript models the hang", () => {
  const inputs = [
    { name: "X", kind: "integer" as const, min: 0, max: 10, scale: 0 },
  ];

  const tsModule = (_input: string[]): string[] => {
    throw new NonTerminationError("loop counter wraps");
  };

  beforeEach(() => {
    mockExecute.mockResolvedValue(makeOracleResult([], 1, /* timedOut */ true));
  });

  it("lights the no-crash candle: both sides agree the program never ends", async () => {
    const events: RitualEvent[] = [];
    const result = await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    expect(result.passed).toBe(true);
    const lit = collectEvents(events, "candle-lit") as Array<{ property: string }>;
    expect(lit.some((e) => e.property === "no-crash-or-timeout")).toBe(true);
  });
});

describe("perform – first input hangs", () => {
  const inputs = [
    { name: "X", kind: "integer" as const, min: 0, max: 10, scale: 0 },
  ];

  it("still discovers the output lines from a later input", async () => {
    mockExecute.mockReset();
    mockExecute
      .mockResolvedValueOnce(makeOracleResult([], 1, /* timedOut */ true))
      .mockResolvedValue(makeOracleResult(["A", "B"]));
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule: () => ["A", "B"], inputs, numRuns: 20, seed: 7 },
      (e) => events.push(e)
    );
    const verdicts = events
      .filter((e) => e.type === "candle-lit" || e.type === "candle-failed")
      .map((e) => (e as { property: string }).property);
    expect(verdicts).toContain("output-line-0");
    expect(verdicts).toContain("output-line-1");
  });
});

describe("perform – memoises COBOL runs across properties", () => {
  const inputs = [
    { name: "X", kind: "integer" as const, min: 0, max: 10, scale: 0 },
  ];

  it("runs each distinct input through COBOL at most once", async () => {
    mockExecute.mockReset();
    mockExecute.mockResolvedValue(makeOracleResult(["A", "B"]));
    await perform(
      { binaryPath: "/fake/bin", tsModule: () => ["A", "B"], inputs, numRuns: 20, seed: 42 },
      () => {}
    );
    const keys = mockExecute.mock.calls.map((c) => JSON.stringify(c[1]));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

// ---------------------------------------------------------------------------
// No output lines: COBOL produces no stdout
// ---------------------------------------------------------------------------

describe("perform – COBOL produces no output lines", () => {
  const inputs = [
    { name: "X", kind: "integer" as const, min: 0, max: 10, scale: 0 },
  ];

  const tsModule = (_input: string[]) => [];

  beforeEach(() => {
    // Empty stdout, successful exit.
    mockExecute.mockResolvedValue(makeOracleResult([]));
  });

  it("still passes (no output lines to compare)", async () => {
    const result = await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      () => {}
    );

    expect(result.passed).toBe(true);
    expect(result.hauntings).toBe(0);
  });

  it("only emits candle-lit for no-crash-or-timeout (no output-line candles)", async () => {
    const events: RitualEvent[] = [];
    await perform(
      { binaryPath: "/fake/bin", tsModule, inputs, numRuns: 5 },
      (e) => events.push(e)
    );

    const lit = collectEvents(events, "candle-lit") as Array<{
      property: string;
    }>;
    const properties = lit.map((e) => e.property);
    expect(properties).toEqual(["no-crash-or-timeout"]);
  });
});
