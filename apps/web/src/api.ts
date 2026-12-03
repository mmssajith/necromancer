import type { ProgramSpec } from "@necromancer/llm";
import type { CompilerError } from "@necromancer/oracle";

export type { ProgramSpec, CompilerError };

export interface Demo {
  name: string;
  description: string;
  source: string;
}

export interface Config {
  liveResurrection: boolean;
  maxSourceBytes: number;
}

export interface Summoned {
  id: string;
  precomputed: boolean;
  spec: ProgramSpec;
  tsSource: string;
  typeCheck: "passed";
}

export type SummonFailure =
  | { kind: "errors"; stage: "compile" | "subset"; errors: CompilerError[] }
  | { kind: "message"; message: string };

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return (await res.json()) as T;
}

export const fetchDemos = (): Promise<Demo[]> => getJson<Demo[]>("/api/demos");
export const fetchConfig = (): Promise<Config> => getJson<Config>("/api/config");

export async function summon(source: string): Promise<{ ok: true; value: Summoned } | { ok: false; failure: SummonFailure }> {
  let res: Response;
  try {
    res = await fetch("/api/summon", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source }),
    });
  } catch {
    return { ok: false, failure: { kind: "message", message: "The server could not be reached." } };
  }
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    stage?: "compile" | "subset" | "llm";
    errors?: CompilerError[];
    error?: string;
  } & Partial<Summoned>;

  if (res.ok && body.ok && body.id && body.spec && body.tsSource !== undefined) {
    return {
      ok: true,
      value: { id: body.id, precomputed: Boolean(body.precomputed), spec: body.spec, tsSource: body.tsSource, typeCheck: "passed" },
    };
  }
  if ((body.stage === "compile" || body.stage === "subset") && body.errors) {
    return { ok: false, failure: { kind: "errors", stage: body.stage, errors: body.errors } };
  }
  if (res.status === 429) {
    return { ok: false, failure: { kind: "message", message: "Too many summonings. Wait a minute and try again." } };
  }
  return { ok: false, failure: { kind: "message", message: body.error ?? `The summoning failed (HTTP ${res.status}).` } };
}
