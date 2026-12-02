# Design Document

## Overview

```
 Browser (React ritual chamber)
   │  POST /api/summon {source}          → compile + spec + TypeScript
   │  GET  /api/ritual/:id  (SSE stream) → candle / haunting events
   ▼
 Fastify API ── packages/oracle   (cobc compile, run binary with stdin)
             ├─ packages/llm      (spec + translation prompts, Bedrock)
             ├─ packages/ritual   (fast-check differential runner)
             └─ packages/resurrected (precomputed demo translations)
```

All three demo programs ship with precomputed specs and translations so the demo works
even if the LLM is slow or unavailable. Custom programs go through the live LLM path.

## Components and Interfaces

### packages/oracle
```ts
compile(source: string): Promise<{ ok: true; binaryPath: string } | { ok: false; errors: CompilerError[] }>
execute(binaryPath: string, stdinLines: string[], timeoutMs = 2000): Promise<{ stdout: string[]; exitCode: number; timedOut: boolean }>
```
- Writes source to a temp dir, runs `cobc -x -free -o <bin> <src>`.
- Executes with `child_process.spawn`, empty env, 2 s timeout, output capped at 64 KB.
- Binaries are cached by SHA-256 of the source.

### packages/llm
```ts
interface Necromancer {
  writeSpec(source: string): Promise<ProgramSpec>
  resurrect(source: string, spec: ProgramSpec): Promise<string /* TS module source */>
}
```
`ProgramSpec` includes `inputs: InputDomain[]` where
`InputDomain = { name; kind: 'decimal' | 'integer' | 'text'; min; max; scale; maxLength? }`.
Prompts embed the COBOL numeric-semantics rules from `.kiro/steering/tech.md`.

### packages/ritual
```ts
perform(opts: { binaryPath; tsModule; inputs: InputDomain[]; numRuns: number },
        onEvent: (e: RitualEvent) => void): Promise<RitualResult>
```
- Builds a fast-check arbitrary per `InputDomain`: biased toward boundaries (0, max,
  max+1 for overflow, values with `scale + 1` decimals to trigger truncation).
- Property: `cobolOutput(input) === tsOutput(input)` line by line.
- Groups properties for the UI: one candle per output line (e.g. BALANCE, INTEREST)
  plus one for "no crash / no timeout".
- On failure, fast-check shrinking produces the minimal counterexample → `haunting` event.

### apps/api
- `POST /api/summon` → compile → spec → translate → type-check (`tsc --noEmit` on the
  module) → returns `{ id, spec, tsSource }`.
- `GET /api/ritual/:id` → SSE events: `candle-lit`, `candle-failed`, `haunting`,
  `progress`, `complete`.
- `GET /api/export/:id` → zip.

### apps/web
- **Altar** (left): COBOL source. **Tome** (centre): generated spec. **Vessel** (right):
  TypeScript. **Candle row** (bottom): one candle per property with text status.
- Theme tokens in CSS variables; `prefers-reduced-motion` disables flicker.

## Data Models

```ts
type RitualEvent =
  | { type: 'progress'; run: number; total: number }
  | { type: 'candle-lit'; property: string }
  | { type: 'candle-failed'; property: string }
  | { type: 'haunting'; property: string; input: string[]; cobol: string[]; ts: string[] }
  | { type: 'complete'; runs: number; hauntings: number }
```

## Error Handling
- Compile errors → returned with line numbers; ritual not offered.
- LLM failure → retry once; demo programs fall back to precomputed results.
- COBOL timeout → counted as a haunting for the "no crash" candle.

## Testing Strategy
- **Unit:** oracle compile/execute; decimal helpers (truncate, roundHalfAwayFromZero).
- **Property-based:** for each demo program, `<program>.equivalence.test.ts` compares
  COBOL vs TypeScript over ≥200 generated inputs. Decimal helpers also get properties
  (e.g. truncation never increases magnitude; rounding error ≤ half a unit).
- **Known trap to demonstrate:** `INTEREST` with principal `1000.005` truncates to
  `1000.00` in COBOL. A naive float translation diverges; the ritual must catch it.

## Security
Running user-supplied COBOL is arbitrary code execution. Hackathon mitigations: no
network, empty env, 2 s timeout, output cap, non-root container user, temp-dir cleanup.
Documented as a known limitation in the README.
