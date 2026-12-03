/**
 * API tests. Oracle-dependent suites run only where `cobc` is installed:
 *   docker compose run --rm dev sh -c "npm ci && npx vitest run apps/api"
 *
 * **Validates: Requirements 1.1–1.4, 4.4, 6.1**
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import type { FastifyInstance } from "fastify";
import type { ProgramSpec } from "@necromancer/llm";
import type { RitualEvent } from "@necromancer/ritual";
import { DEMOS } from "@necromancer/resurrected";
import { buildApp, MAX_SOURCE_BYTES } from "./app.js";

function isCobcAvailable(): boolean {
  try {
    execFileSync("cobc", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function parseSse(body: string): RitualEvent[] {
  return body
    .split("\n\n")
    .filter((chunk) => chunk.startsWith("data: "))
    .map((chunk) => JSON.parse(chunk.slice("data: ".length)) as RitualEvent);
}

const INTEREST = DEMOS.find((d) => d.name === "INTEREST")!;

describe("API without the COBOL oracle", () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildApp({ necromancer: null });
  });
  afterAll(() => app.close());

  it("GET /api/demos lists the three demo programs with their COBOL source", async () => {
    const res = await app.inject({ method: "GET", url: "/api/demos" });
    expect(res.statusCode).toBe(200);
    const demos = res.json<Array<{ name: string; source: string }>>();
    expect(demos.map((d) => d.name)).toEqual(["INTEREST", "PAYROLL", "LOANCHK"]);
    for (const d of demos) expect(d.source).toContain("PROCEDURE DIVISION");
  });

  it("GET /api/config reports live resurrection off without an LLM", async () => {
    const res = await app.inject({ method: "GET", url: "/api/config" });
    expect(res.json()).toEqual({ liveResurrection: false, maxSourceBytes: MAX_SOURCE_BYTES });
  });

  it("rejects an empty program", async () => {
    const res = await app.inject({ method: "POST", url: "/api/summon", payload: { source: "  " } });
    expect(res.statusCode).toBe(400);
  });

  it("rejects programs over 50 KB with a clear message (Req 1.3)", async () => {
    const source = "*> padding\n".repeat(6000);
    const res = await app.inject({ method: "POST", url: "/api/summon", payload: { source } });
    expect(res.statusCode).toBe(413);
    expect(res.json<{ error: string }>().error).toMatch(/50 KB/);
  });

  it("refuses CALL \"SYSTEM\" before compiling, with the line number", async () => {
    const source = [
      "IDENTIFICATION DIVISION.",
      "PROGRAM-ID. EVIL.",
      "PROCEDURE DIVISION.",
      '    CALL "SYSTEM" USING "cat /proc/1/environ"',
      "    STOP RUN.",
    ].join("\n");
    const res = await app.inject({ method: "POST", url: "/api/summon", payload: { source } });
    expect(res.statusCode).toBe(422);
    const body = res.json<{ stage: string; errors: Array<{ line: number; message: string }> }>();
    expect(body.stage).toBe("subset");
    expect(body.errors[0]).toMatchObject({ line: 4 });
    expect(body.errors[0]?.message).toMatch(/^CALL is not supported/);
  });

  it("returns 404 for an unknown ritual or export id", async () => {
    expect((await app.inject({ method: "GET", url: "/api/ritual/nope" })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/api/export/nope" })).statusCode).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// End-to-end with GnuCOBOL
// ---------------------------------------------------------------------------

/**
 * A naive "LLM" translation of INTEREST that uses JavaScript floats and
 * Math.round. It must be caught: 1000.005 is truncated to 1000.00 by COBOL.
 */
const NAIVE_INTEREST_TS = `
export function run(input: string[]): string[] {
  let balance: number = Number(input[0]);
  const rate: number = Number(input[1]);
  const years: number = Math.trunc(Number(input[2]));
  let total = 0;
  for (let i = 1; i <= years; i++) {
    const yearInt = Math.round(balance * rate) / 100;
    balance += yearInt;
    total += yearInt;
  }
  return ["BALANCE " + balance.toFixed(2), "INTEREST " + total.toFixed(2)];
}
`;

function fakeNecromancer(tsSource: string) {
  return {
    writeSpec: async (): Promise<ProgramSpec> => ({ ...INTEREST.spec, name: "CUSTOM" }),
    resurrect: async (): Promise<string> => tsSource,
  };
}

describe.skipIf(!isCobcAvailable())("API with the COBOL oracle", () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildApp({ necromancer: null });
  });
  afterAll(() => app.close());

  it("reports compiler errors with line numbers and stops (Req 1.4)", async () => {
    const source = "IDENTIFICATION DIVISION.\nPROGRAM-ID. BAD.\nPROCEDURE DIVISION.\n    MOVE X TO Y.\n";
    const res = await app.inject({ method: "POST", url: "/api/summon", payload: { source } });
    expect(res.statusCode).toBe(422);
    const body = res.json<{ stage: string; errors: Array<{ line: number }> }>();
    expect(body.stage).toBe("compile");
    expect(body.errors.length).toBeGreaterThan(0);
    expect(body.errors[0]?.line).toBeGreaterThan(0);
  });

  it("turns a Bedrock rejection into a clear 502, not an internal error", async () => {
    const denied = Object.assign(new Error("model is not available for this account"), {
      name: "AccessDeniedException",
      $metadata: { httpStatusCode: 403 },
    });
    const live = await buildApp({
      necromancer: { writeSpec: () => Promise.reject(denied), resurrect: async () => "" },
    });
    try {
      const source = INTEREST.cobolSource.replace("PROGRAM-ID. INTEREST.", "PROGRAM-ID. DENIED.");
      const res = await live.inject({ method: "POST", url: "/api/summon", payload: { source } });
      expect(res.statusCode).toBe(502);
      const body = res.json<{ stage: string; error: string }>();
      expect(body.stage).toBe("llm");
      expect(body.error).toContain("AccessDeniedException");
      expect(body.error).not.toContain("this account");
    } finally {
      await live.close();
    }
  });

  it("explains that custom programs need an LLM when none is configured", async () => {
    const source = INTEREST.cobolSource.replace("INTEREST.", "INTEREST2.");
    const res = await app.inject({ method: "POST", url: "/api/summon", payload: { source } });
    expect(res.statusCode).toBe(503);
  });

  for (const demo of DEMOS) {
    it(
      `${demo.name}: summon → ritual with zero hauntings → export zip`,
      async () => {
        // CRLF line endings (pasted from Windows) must still match the demo.
        const source = demo.cobolSource.replace(/\n/g, "\r\n");
        const summon = await app.inject({ method: "POST", url: "/api/summon", payload: { source } });
        expect(summon.statusCode).toBe(200);
        const body = summon.json<{ id: string; precomputed: boolean; tsSource: string }>();
        expect(body.precomputed).toBe(true);
        expect(body.tsSource).toContain("export function run");

        const ritual = await app.inject({ method: "GET", url: `/api/ritual/${body.id}` });
        expect(ritual.headers["content-type"]).toMatch(/text\/event-stream/);
        const events = parseSse(ritual.body);
        const hauntings = events.filter((e) => e.type === "haunting");
        expect(hauntings).toEqual([]);
        const complete = events.at(-1);
        expect(complete).toMatchObject({ type: "complete", hauntings: 0 });
        expect((complete as { runs: number }).runs).toBeGreaterThanOrEqual(200 * 2);
        expect(events.some((e) => e.type === "progress")).toBe(true);

        const zip = await app.inject({ method: "GET", url: `/api/export/${body.id}` });
        expect(zip.headers["content-type"]).toBe("application/zip");
        const names = zip.rawPayload.toString("latin1");
        const mod = demo.name.toLowerCase();
        for (const file of ["spec.md", `${mod}.ts`, `${mod}.equivalence.test.ts`, "decimal.ts", `${demo.name}.cbl`]) {
          expect(names).toContain(`${mod}-resurrection/${file}`);
        }
      },
      180_000,
    );
  }

  it(
    "live path: a naive float translation is caught as a haunting",
    async () => {
      const live = await buildApp({ necromancer: fakeNecromancer(NAIVE_INTEREST_TS) });
      try {
        const source = INTEREST.cobolSource.replace("PROGRAM-ID. INTEREST.", "PROGRAM-ID. CUSTOM.");
        const summon = await live.inject({ method: "POST", url: "/api/summon", payload: { source } });
        expect(summon.statusCode).toBe(200);
        const { id, precomputed } = summon.json<{ id: string; precomputed: boolean }>();
        expect(precomputed).toBe(false);

        const events = parseSse((await live.inject({ method: "GET", url: `/api/ritual/${id}` })).body);
        const hauntings = events.filter((e) => e.type === "haunting");
        expect(hauntings.length).toBeGreaterThan(0);
        expect(events.some((e) => e.type === "candle-failed")).toBe(true);
      } finally {
        await live.close();
      }
    },
    180_000,
  );
});
