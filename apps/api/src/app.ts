import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import rateLimit from "@fastify/rate-limit";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { compile } from "@necromancer/oracle";
import type { CompilerError } from "@necromancer/oracle";
import { createNecromancer, ResurrectionError, SpecParseError } from "@necromancer/llm";
import type { ProgramSpec } from "@necromancer/llm";
import { perform } from "@necromancer/ritual";
import type { RitualEvent } from "@necromancer/ritual";
import { DEMOS } from "@necromancer/resurrected";
import { checkSupportedSubset } from "./subset.js";
import { loadTsModule, type TsRun } from "./tsModule.js";
import { buildExportZip, exportFileName } from "./exportZip.js";

/** Requirement 1.3 */
export const MAX_SOURCE_BYTES = 50 * 1024;
/** Requirement 4.1: at least 200 inputs per property. */
const RITUAL_RUNS = 200;
/** Rituals spawn many COBOL processes; cap how many run at once. */
const MAX_CONCURRENT_RITUALS = 4;
/** Summoned programs kept in memory; the oldest is dropped first. */
const MAX_STORED_PROGRAMS = 200;

type Necromancer = ReturnType<typeof createNecromancer>;

export interface AppOptions {
  /** Directory with the built web app (index.html). Served when it exists. */
  webDir?: string;
  /** LLM used for custom programs. `null` turns live resurrection off. */
  necromancer?: Necromancer | null;
  logger?: boolean;
}

interface StoredProgram {
  id: string;
  cobolSource: string;
  binaryPath: string;
  spec: ProgramSpec;
  tsSource: string;
  run: TsRun;
}

/** Line endings and trailing whitespace must not stop a demo from matching. */
function normalise(source: string): string {
  return source.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").trim();
}

/** Live resurrection needs Bedrock credentials. */
export function llmConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env["AWS_ACCESS_KEY_ID"] || env["AWS_PROFILE"] || env["AWS_BEARER_TOKEN_BEDROCK"]);
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const necromancer =
    options.necromancer !== undefined
      ? options.necromancer
      : llmConfigured()
        ? createNecromancer()
        : null;

  const app = Fastify({ logger: options.logger ?? false, bodyLimit: MAX_SOURCE_BYTES * 2 });
  const programs = new Map<string, StoredProgram>();
  let activeRituals = 0;

  const remember = (program: StoredProgram): void => {
    programs.set(program.id, program);
    while (programs.size > MAX_STORED_PROGRAMS) {
      const oldest = programs.keys().next().value;
      if (oldest === undefined) break;
      programs.delete(oldest);
    }
  };

  await app.register(rateLimit, { global: false });

  app.setErrorHandler((error, _request, reply) => {
    app.log.error(error);
    if (error instanceof SpecParseError) {
      return reply.status(502).send({ ok: false, error: "The spec could not be written. Try again." });
    }
    if (error instanceof ResurrectionError) {
      return reply.status(502).send({
        ok: false,
        error: "The generated TypeScript failed type-checking twice.",
        typeErrors: error.typeErrors,
      });
    }
    // AWS SDK errors carry $metadata: wrong model ID, no model access, IAM, throttling.
    if (typeof (error as { $metadata?: unknown }).$metadata === "object") {
      return reply.status(502).send({
        ok: false,
        stage: "llm",
        error: `Amazon Bedrock rejected the request (${error.name}). Check BEDROCK_MODEL_ID, model access in the Bedrock console, and the IAM permissions.`,
      });
    }
    const status = error.statusCode ?? 500;
    return reply.status(status).send({
      ok: false,
      error: status >= 500 ? "Internal server error" : error.message,
    });
  });

  app.get("/health", async () => ({ status: "ok" }));

  app.get("/api/config", async () => ({
    liveResurrection: necromancer !== null,
    maxSourceBytes: MAX_SOURCE_BYTES,
  }));

  // Requirement 1.1: the three demo programs.
  app.get("/api/demos", async () =>
    DEMOS.map((d) => ({ name: d.name, description: d.spec.description, source: d.cobolSource })),
  );

  // -------------------------------------------------------------------------
  // POST /api/summon: compile → spec → TypeScript (Requirements 1–3)
  // -------------------------------------------------------------------------
  app.post<{ Body: { source?: unknown } }>(
    "/api/summon",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const source = request.body?.source;
      if (typeof source !== "string" || source.trim().length === 0) {
        return reply.status(400).send({ ok: false, error: "Paste a COBOL program first." });
      }
      if (Buffer.byteLength(source, "utf8") > MAX_SOURCE_BYTES) {
        return reply.status(413).send({
          ok: false,
          error: `The program is larger than ${MAX_SOURCE_BYTES / 1024} KB. Necromancer accepts single programs up to 50 KB.`,
        });
      }

      const subsetErrors = checkSupportedSubset(source);
      if (subsetErrors.length > 0) {
        return reply.status(422).send({ ok: false, stage: "subset", errors: subsetErrors });
      }

      const compiled = await compile(source);
      if (!compiled.ok) {
        return reply
          .status(422)
          .send({ ok: false, stage: "compile", errors: compiled.errors satisfies CompilerError[] });
      }

      const demo = DEMOS.find((d) => normalise(d.cobolSource) === normalise(source));
      let spec: ProgramSpec;
      let tsSource: string;
      let run: TsRun;

      if (demo) {
        spec = demo.spec;
        tsSource = demo.tsModule;
        run = demo.run;
      } else {
        if (!necromancer) {
          return reply.status(503).send({
            ok: false,
            stage: "llm",
            error:
              "Live resurrection is turned off on this deployment (no LLM credentials). The three demo programs still work.",
          });
        }
        spec = await necromancer.writeSpec(source);
        // resurrect() type-checks with tsc and retries once (Requirement 3.4).
        tsSource = await necromancer.resurrect(source, spec);
        try {
          run = loadTsModule(tsSource);
        } catch (err) {
          return reply.status(502).send({
            ok: false,
            stage: "llm",
            error: `The generated TypeScript could not be loaded: ${(err as Error).message}`,
          });
        }
      }

      const id = randomUUID();
      remember({ id, cobolSource: source, binaryPath: compiled.binaryPath, spec, tsSource, run });

      return reply.send({
        ok: true,
        id,
        precomputed: demo !== undefined,
        spec,
        tsSource,
        typeCheck: "passed",
      });
    },
  );

  // -------------------------------------------------------------------------
  // GET /api/ritual/:id: Server-Sent Events (Requirement 4)
  // -------------------------------------------------------------------------
  app.get<{ Params: { id: string } }>("/api/ritual/:id", async (request, reply) => {
    const program = programs.get(request.params.id);
    if (!program) {
      return reply.status(404).send({ ok: false, error: "Unknown program. Summon it again." });
    }
    if (activeRituals >= MAX_CONCURRENT_RITUALS) {
      return reply.status(503).send({ ok: false, error: "Too many rituals in progress. Try again shortly." });
    }

    activeRituals++;
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const abort = new AbortController();
    // The response closing before we end it means the client went away.
    // (request.raw "close" can fire as soon as the request body is consumed.)
    res.on("close", () => {
      if (!res.writableFinished) abort.abort();
    });
    const send = (event: RitualEvent | { type: "error"; message: string }): void => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    try {
      await perform(
        {
          binaryPath: program.binaryPath,
          tsModule: program.run,
          inputs: program.spec.inputs,
          numRuns: RITUAL_RUNS,
          signal: abort.signal,
        },
        send,
      );
    } catch (err) {
      app.log.error(err, "ritual failed");
      send({ type: "error", message: "The ritual failed unexpectedly." });
    } finally {
      activeRituals--;
      res.end();
    }
  });

  // -------------------------------------------------------------------------
  // GET /api/export/:id: zip with spec, module and equivalence test (Req. 6)
  // -------------------------------------------------------------------------
  app.get<{ Params: { id: string } }>("/api/export/:id", async (request, reply) => {
    const program = programs.get(request.params.id);
    if (!program) {
      return reply.status(404).send({ ok: false, error: "Unknown program. Summon it again." });
    }
    const zip = await buildExportZip(program);
    return reply
      .header("Content-Type", "application/zip")
      .header("Content-Disposition", `attachment; filename="${exportFileName(program.spec)}"`)
      .send(zip);
  });

  // -------------------------------------------------------------------------
  // Web app (single image serves API + UI)
  // -------------------------------------------------------------------------
  if (options.webDir && existsSync(options.webDir)) {
    await app.register(fastifyStatic, { root: options.webDir });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === "GET" && !request.url.startsWith("/api/")) {
        return reply.sendFile("index.html");
      }
      return reply.status(404).send({ ok: false, error: "Not found" });
    });
  }

  return app;
}
