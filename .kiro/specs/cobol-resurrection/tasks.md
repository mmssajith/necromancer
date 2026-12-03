# Implementation Plan

- [x] 1. Set up the monorepo
  - npm workspaces with `apps/api`, `apps/web`, `packages/{oracle,llm,ritual,resurrected}`
  - Shared `tsconfig.base.json` (strict), vitest, fast-check, decimal.js
  - _Requirements: all_

- [x] 2. Build the COBOL oracle
  - [x] 2.1 `compile()` using `cobc -x -free`, parsing compiler errors with line numbers
    - _Requirements: 1.2, 1.4_
  - [x] 2.2 `execute()` with stdin lines, 2 s timeout, empty env, output cap, binary cache
    - _Requirements: 4.2, 4.5_
  - [x] 2.3 Unit tests against `samples/cobol/*` using known input/output pairs
    - _Requirements: 1.2, 4.2_

- [x] 3. COBOL decimal helpers in TypeScript
  - [x] 3.1 `truncateToScale`, `roundHalfAwayFromZero`, `fitToPic(value, intDigits, scale, signed)`, `numval`
    - _Requirements: 3.2, 3.3_
  - [x] 3.2 Property-based tests for each helper
    - _Requirements: 3.3_

- [x] 4. Hand-verified demo resurrections
  - [x] 4.1 Spec + TypeScript for INTEREST, PAYROLL, LOANCHK in `packages/resurrected`
    - _Requirements: 2.1, 3.1–3.3_
  - [x] 4.2 `<program>.equivalence.test.ts` comparing against the oracle (≥200 runs, boundary-biased)
    - _Requirements: 4.1–4.3_

- [x] 5. Ritual runner
  - [x] 5.1 Build arbitraries from `InputDomain` (boundaries, overflow, extra decimals)
    - _Requirements: 4.1_
  - [x] 5.2 Per-output-line properties, shrinking, event emitter
    - _Requirements: 4.2–4.4_

- [x] 6. LLM layer (Bedrock)
  - [x] 6.1 `writeSpec` prompt producing `ProgramSpec` JSON (validated with zod)
    - _Requirements: 2.1–2.3_
  - [x] 6.2 `resurrect` prompt producing a TS module; type-check with `tsc --noEmit`; one retry on failure
    - _Requirements: 3.1–3.4_

- [x] 7. API
  - [x] 7.1 `POST /api/summon`, `GET /api/ritual/:id` (SSE), `GET /api/export/:id`
    - _Requirements: 1.1–1.4, 4.4, 6.1_

- [x] 8. Ritual chamber UI
  - [x] 8.1 Program picker + paste area
    - _Requirements: 1.1, 1.3_
  - [x] 8.2 Three-panel Altar / Tome / Vessel layout with line-linked spec rules
    - _Requirements: 2.3, 3.4_
  - [x] 8.3 Candle row driven by SSE, hauntings list, completion state
    - _Requirements: 5.1, 5.2_
  - [x] 8.4 Accessibility pass: contrast, text statuses, reduced motion
    - _Requirements: 5.3, 5.4_

- [ ] 9. Ship it
  - [x] 9.1 Dockerfile (Node 20 + gnucobol, non-root), deploy, public URL
  - [~] 9.2 README, demo video (<3 min), Kiro write-up, Devpost submission
