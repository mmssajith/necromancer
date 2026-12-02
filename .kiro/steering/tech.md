---
inclusion: always
---

# Tech stack and conventions

## Stack
- **Language:** TypeScript everywhere (strict mode). Node 20+.
- **Monorepo:** npm workspaces.
- **API:** Fastify (`apps/api`). Server-Sent Events for streaming ritual results.
- **Web:** Vite + React (`apps/web`). Plain CSS modules; no UI kit.
- **COBOL oracle:** GnuCOBOL 3.x (`cobc -x -free`). Compiled binaries are run as child
  processes with stdin input, a 2 s timeout and no network.
- **Property-based testing:** `fast-check`, run under `vitest`.
- **LLM:** provider-agnostic interface in `packages/llm`; default implementation uses
  Amazon Bedrock (Claude). Key from env, never committed.
- **Deploy:** single Docker image (Node + GnuCOBOL) serving API and built web app.

## COBOL numeric semantics the TypeScript MUST reproduce
These are the classic sources of behavioural drift. Every generated module and every
test must account for them:
- `PIC 9(n)V9(m)` fields are **fixed-point decimals**. Never use JS floating point for
  money. Use integer minor units (bigint) or a decimal library (`decimal.js`).
- Assigning to a field **truncates** extra decimal places and high-order digits unless
  `ROUNDED` is specified.
- `ROUNDED` means **round half away from zero** (not banker's rounding, not
  `Math.round` on negatives).
- Unsigned fields (`PIC 9` without `S`) drop the sign.
- `FUNCTION NUMVAL` parses leading/trailing spaces and a decimal point.
- `ON SIZE ERROR` branches must be modelled explicitly.

## Code conventions
- Each resurrected program lives in `packages/resurrected/src/<program>.ts` and exports
  a pure function `run(input: string[]): string[]` that mirrors stdin lines → stdout lines.
- No `any`. No floating-point arithmetic on money values.
- Every resurrected module has a matching `<program>.equivalence.test.ts` that uses
  fast-check to compare against the COBOL oracle.
