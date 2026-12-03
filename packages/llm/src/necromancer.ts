import {
  BedrockRuntimeClient,
  ConverseCommand,
} from "@aws-sdk/client-bedrock-runtime";
import { ProgramSpecSchema, type ProgramSpec } from "./schemas.js";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * Any Bedrock text model that supports the Converse API. Newer models need an
 * inference profile ID (a `us.` or `global.` prefix), not the bare model ID.
 */
const DEFAULT_MODEL_ID = "us.amazon.nova-pro-v1:0";

function modelId(): string {
  return process.env["BEDROCK_MODEL_ID"] || DEFAULT_MODEL_ID;
}

// ---------------------------------------------------------------------------
// writeSpec system prompt
// ---------------------------------------------------------------------------

const SPEC_SYSTEM_PROMPT = `You are an expert COBOL reverse-engineering assistant. Your job is to
analyse COBOL programs and produce a structured specification of their behaviour.

COBOL numeric semantics to keep in mind:
- PIC 9(n)V9(m) defines an unsigned decimal with n integer digits and m decimal places.
  The V is an implied decimal point; no sign or decimal character is stored.
- PIC S9(n)V9(m) is the same but signed.
- PIC X(n) is an alphanumeric (text) field of exactly n characters.
- COMPUTE with ROUNDED uses half-away-from-zero rounding (round half up for positive values).
- COMPUTE without ROUNDED truncates (not rounds) any excess decimal places toward zero.
- Assignment to a PIC field truncates digits that exceed the picture width on either side
  (left truncation loses high-order digits; right truncation loses low-order decimal places).
- FUNCTION NUMVAL(str) converts a string to a number, stripping leading/trailing spaces.
- FUNCTION TRIM(str) removes leading and trailing spaces.
- ACCEPT reads one line from stdin; DISPLAY writes one line to stdout.
- PERFORM VARYING i FROM a BY b UNTIL i > c iterates like a for-loop.

When you identify inputs and outputs, map each COBOL field to:
- kind: "decimal" for PIC 9(n)V9(m) / S9(n)V9(m), "integer" for PIC 9(n) with m=0, "text" for PIC X(n)
- min / max: the minimum and maximum representable values given the picture clause
- scale: the number of decimal places (m in V9(m)), 0 for integer fields
- maxLength: for text fields, the character width
- For text fields set min, max and scale to 0. Every input must have name, kind, min, max and scale.

Respond ONLY with valid JSON that exactly matches this TypeScript type (no markdown, no commentary):
{
  "name": string,
  "description": string,
  "inputs": Array<{
    "name": string,
    "kind": "decimal" | "integer" | "text",
    "min": number,
    "max": number,
    "scale": number,
    "maxLength"?: number
  }>,
  "outputs": Array<{
    "name": string,
    "description": string,
    "picClause": string
  }>,
  "businessRules": Array<{
    "description": string,
    "cobolLines": number[]
  }>,
  "numericEdgeCases": string[]
}`;

// ---------------------------------------------------------------------------
// resurrect system prompt
// ---------------------------------------------------------------------------

const RESURRECT_SYSTEM_PROMPT = `You are an expert COBOL-to-TypeScript transpiler. Given a COBOL program and its
specification, produce an equivalent TypeScript module.

Requirements:
1. Export a single function: export function run(input: string[]): string[]
   - input: array of stdin lines (one per ACCEPT statement, in order)
   - output: array of stdout lines (one per DISPLAY statement, in order)
2. Never use JavaScript floating-point arithmetic for fixed-point fields.
   Always import and use the @necromancer/decimal helpers:
   import { Decimal, truncateToScale, roundHalfAwayFromZero, fitToPic, numval, NonTerminationError } from "@necromancer/decimal";
3. COBOL numeric semantics you MUST reproduce:
   - Assignment to a PIC field: use truncateToScale(value, scale) followed by fitToPic(value, intDigits, scale, signed)
   - COMPUTE ... ROUNDED: use roundHalfAwayFromZero(value, scale) for the final step
   - COMPUTE without ROUNDED: use truncateToScale(value, scale) for the final step
   - FUNCTION NUMVAL(str): use numval(str)
4. Output formatting must match COBOL DISPLAY exactly:
   - Numeric fields: format to the correct number of decimal places
   - Use toFixed(scale) on the Decimal value for display
   - Reproduce any space-padding or right-alignment that the COBOL DISPLAY produces
5. The module must be valid TypeScript (strict mode, ESNext module).
6. Do NOT use any other third-party dependencies beyond @necromancer/decimal.
7. If the COBOL program would never terminate for some input (for example a PIC 9(n)
   loop counter that wraps to zero before the UNTIL condition becomes true), do not fix
   it: throw new NonTerminationError("<reason>") for exactly those inputs.

Respond ONLY with the raw TypeScript source code. No markdown code fences, no commentary, no explanation.`;

// ---------------------------------------------------------------------------
// LLM invocation
// ---------------------------------------------------------------------------

/** Extract the first JSON object from a string, stripping markdown code fences if present. */
export function extractJson(raw: string): string {
  // Strip ```json ... ``` or ``` ... ``` fences
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch?.[1] !== undefined) {
    return fenceMatch[1].trim();
  }

  // Find the first { and the matching last }
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    return raw.slice(start, end + 1);
  }

  return raw.trim();
}

/**
 * Extract TypeScript source from an LLM response.
 * Strips markdown code fences (```typescript ... ``` or ``` ... ```) if present.
 */
export function extractTypeScript(raw: string): string {
  // Strip ```typescript ... ``` or ```ts ... ``` or plain ``` ... ``` fences
  const fenceMatch = raw.match(/```(?:typescript|ts)?\s*([\s\S]*?)```/);
  if (fenceMatch?.[1] !== undefined) {
    return fenceMatch[1].trim();
  }
  return raw.trim();
}

export class SpecParseError extends Error {
  public readonly raw: string;

  constructor(
    message: string,
    raw: string,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = "SpecParseError";
    this.raw = raw;
  }
}

export class ResurrectionError extends Error {
  public readonly typeErrors: string;

  constructor(message: string, typeErrors: string, cause?: unknown) {
    super(message, { cause });
    this.name = "ResurrectionError";
    this.typeErrors = typeErrors;
  }
}

// ---------------------------------------------------------------------------
// tsc type-check helper
// ---------------------------------------------------------------------------

// Resolve the workspace root relative to this source file (packages/llm/src → ../../..)
const __filename = fileURLToPath(import.meta.url);
const __dirname_llm = dirname(__filename);
const WORKSPACE_ROOT = resolve(__dirname_llm, "../../..");

/**
 * Type-checks a TypeScript module source string using `tsc --noEmit`.
 *
 * Writes the source to a temp file under `$TMPDIR/necromancer-typecheck/<hash>.ts`,
 * generates a minimal tsconfig.json that maps `@necromancer/decimal` to the
 * decimal package's source, runs tsc, then cleans up.
 */
export async function typeCheckModule(
  tsSource: string,
): Promise<{ ok: true } | { ok: false; errors: string }> {
  const hash = createHash("sha256").update(tsSource).digest("hex").slice(0, 16);
  const dir = join(tmpdir(), "necromancer-typecheck", hash);

  try {
    mkdirSync(dir, { recursive: true });

    const srcFile = join(dir, "module.ts");
    writeFileSync(srcFile, tsSource, "utf-8");

    // Point the path alias at the actual decimal package source so tsc can
    // resolve types without needing a build step.
    const decimalSrcPath = resolve(WORKSPACE_ROOT, "packages/decimal/src/index.ts");

    const tsconfig = {
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "bundler",
        lib: ["ES2022"],
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        paths: {
          "@necromancer/decimal": [decimalSrcPath],
        },
      },
      files: ["module.ts"],
    };

    const tsconfigFile = join(dir, "tsconfig.json");
    writeFileSync(tsconfigFile, JSON.stringify(tsconfig, null, 2), "utf-8");

    // On Windows node_modules/.bin/tsc is a shell script; use the .cmd wrapper
    // so we can invoke it directly as a child process without node.
    const isWindows = process.platform === "win32";
    const tscBin = isWindows
      ? resolve(WORKSPACE_ROOT, "node_modules/.bin/tsc.cmd")
      : resolve(WORKSPACE_ROOT, "node_modules/.bin/tsc");

    const result = spawnSync(
      tscBin,
      ["--noEmit", "--project", tsconfigFile],
      {
        encoding: "utf-8",
        timeout: 30_000,
        // .cmd files on Windows require shell:true to execute
        shell: isWindows,
      },
    );

    const output = ((result.stdout ?? "") + (result.stderr ?? "")).trim();

    if (result.status === 0) {
      return { ok: true };
    }

    return { ok: false, errors: output };
  } finally {
    try {
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
      }
    } catch {
      // Best-effort cleanup; don't mask the real error.
    }
  }
}

// ---------------------------------------------------------------------------
// Bedrock invocation helpers
// ---------------------------------------------------------------------------

type Message = { role: "user" | "assistant"; content: string };

async function invokeModelWithMessages(
  client: BedrockRuntimeClient,
  systemPrompt: string,
  messages: Message[],
): Promise<string> {
  // The Converse API has one request shape for every Bedrock model (Amazon
  // Nova, Claude, ...), so changing BEDROCK_MODEL_ID needs no code change.
  const command = new ConverseCommand({
    modelId: modelId(),
    system: [{ text: systemPrompt }],
    messages: messages.map((m) => ({ role: m.role, content: [{ text: m.content }] })),
    inferenceConfig: { maxTokens: 8192, temperature: 0 },
  });

  const response = await client.send(command);

  // Reasoning models can return reasoning blocks before the answer; keep text only.
  const text = (response.output?.message?.content ?? [])
    .map((block) => block.text ?? "")
    .join("");
  if (text.trim() === "") {
    throw new SpecParseError(
      `Bedrock response contained no text (stop reason: ${response.stopReason ?? "unknown"})`,
      JSON.stringify(response.output ?? null),
    );
  }
  if (response.stopReason === "max_tokens") {
    throw new SpecParseError("Bedrock response was cut off at the token limit", text);
  }
  return text;
}

function specRequest(source: string): Message {
  return {
    role: "user",
    content: `Analyse the following COBOL program and return a JSON specification exactly matching the schema described in the system prompt. Include every ACCEPT input as an entry in "inputs", every DISPLAY output in "outputs", every business rule with the COBOL line numbers it appears on, and all numeric edge cases introduced by the PIC clauses or ROUNDED/COMPUTE logic.\n\nCOBOL source:\n\`\`\`cobol\n${source}\n\`\`\``,
  };
}

function parseSpec(raw: string): ProgramSpec {
  const json = extractJson(raw);
  const parsed: unknown = JSON.parse(json);
  return ProgramSpecSchema.parse(parsed);
}

// ---------------------------------------------------------------------------
// createNecromancer factory
// ---------------------------------------------------------------------------

export function createNecromancer(): {
  writeSpec(source: string): Promise<ProgramSpec>;
  resurrect(source: string, spec: ProgramSpec): Promise<string>;
} {
  const client = new BedrockRuntimeClient({
    region: process.env["AWS_REGION"] ?? "us-east-1",
  });

  return {
    async writeSpec(source: string): Promise<ProgramSpec> {
      const messages: Message[] = [specRequest(source)];
      let lastRaw = "";
      let lastError: unknown;

      for (let attempt = 0; attempt < 2; attempt++) {
        // Bedrock errors (access, throttling, model ID, cut-off reply) propagate unchanged.
        const raw = await invokeModelWithMessages(client, SPEC_SYSTEM_PROMPT, messages);
        lastRaw = raw;
        try {
          return parseSpec(raw);
        } catch (err) {
          if (!(err instanceof SyntaxError) && !(err instanceof Error && err.name === "ZodError")) {
            throw err;
          }
          lastError = err;
          // Temperature is 0, so resending the same request returns the same
          // answer. Show the model its answer and what was wrong with it instead.
          messages.push(
            { role: "assistant", content: raw },
            {
              role: "user",
              content: `That JSON does not match the schema. Validation errors:\n${(err as Error).message}\n\nReturn the complete corrected JSON only.`,
            },
          );
        }
      }

      throw new SpecParseError(
        `Failed to parse ProgramSpec after 2 attempts: ${String(lastError)}`,
        lastRaw,
        lastError,
      );
    },

    async resurrect(source: string, spec: ProgramSpec): Promise<string> {
      const userPrompt =
        `You are given a COBOL program and its machine-readable specification.\n` +
        `Generate a TypeScript module that behaves identically to the COBOL program.\n\n` +
        `COBOL source:\n\`\`\`cobol\n${source}\n\`\`\`\n\n` +
        `Program specification (JSON):\n\`\`\`json\n${JSON.stringify(spec, null, 2)}\n\`\`\`\n\n` +
        `Respond with ONLY the TypeScript module source. No markdown, no explanation.`;

      const messages: Message[] = [{ role: "user", content: userPrompt }];

      // --- First attempt ---
      const firstRaw = await invokeModelWithMessages(
        client,
        RESURRECT_SYSTEM_PROMPT,
        messages,
      );
      const firstTs = extractTypeScript(firstRaw);
      const firstCheck = await typeCheckModule(firstTs);

      if (firstCheck.ok) {
        return firstTs;
      }

      // --- Retry with error feedback ---
      const retryMessages: Message[] = [
        ...messages,
        { role: "assistant", content: firstRaw },
        {
          role: "user",
          content:
            `The TypeScript module you generated has type errors. ` +
            `Fix them and return the corrected TypeScript source only (no markdown, no explanation).\n\n` +
            `Type errors:\n${firstCheck.errors}`,
        },
      ];

      const secondRaw = await invokeModelWithMessages(
        client,
        RESURRECT_SYSTEM_PROMPT,
        retryMessages,
      );
      const secondTs = extractTypeScript(secondRaw);
      const secondCheck = await typeCheckModule(secondTs);

      if (secondCheck.ok) {
        return secondTs;
      }

      throw new ResurrectionError(
        `Generated TypeScript failed type-check after 2 attempts`,
        secondCheck.errors,
      );
    },
  };
}
