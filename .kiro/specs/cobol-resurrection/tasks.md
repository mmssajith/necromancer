# Implementation Plan

- [ ] 1. Set up the monorepo
  - npm workspaces with `apps/api`, `apps/web`, `packages/{oracle,llm,ritual,resurrected}`
  - Shared `tsconfig.base.json` (strict), vitest, fast-check, decimal.js
  - _Requirements: all_

- [ ] 2. Build the COBOL oracle
  - [ ] 2.1 `compile()` using `cobc -x -free`, parsing compiler errors with line numbers
    - _Requirements: 1.2, 1.4_
  - [ ] 2.2 `execute()` with stdin lines, 2 s timeout, empty env, output cap, binary cache
    - _Requirements: 4.2, 4.5_
  - [ ] 2.3 Unit tests against `samples/cobol/*` using known input/output pairs
    - _Requirements: 1.2, 4.2_

- [ ] 3. COBOL decimal helpers in TypeScript
  - [ ] 3.1 `truncateToScale`, `roundHalfAwayFromZero`, `fitToPic(value, intDigits, scale, signed)`, `numval`
    - _Requirements: 3.2, 3.3_
  - [ ] 3.2 Property-based tests for each helper
    - _Requirements: 3.3_

- [ ] 4. Hand-verified demo resurrections
  - [ ] 4.1 Spec + TypeScript for INTEREST, PAYROLL, LOANCHK in `packages/resurrected`
    - _Requirements: 2.1, 3.1–3.3_
  - [ ] 4.2 `<program>.equivalence.test.ts` comparing against the oracle (≥200 runs, boundary-biased)
    - _Requirements: 4.1–4.3_

- [ ] 5. Ritual runner
  - [ ] 5.1 Build arbitraries from `InputDomain` (boundaries, overflow, extra decimals)
    - _Requirements: 4.1_
  - [ ] 5.2 Per-output-line properties, shrinking, event emitter
    - _Requirements: 4.2–4.4_

- [ ] 6. LLM layer (Bedrock)
  - [ ] 6.1 `writeSpec` prompt producing `ProgramSpec` JSON (validated with zod)
    - _Requirements: 2.1–2.3_
  - [ ] 6.2 `resurrect` prompt producing a TS module; type-check with `tsc --noEmit`; one retry on failure
    - _Requirements: 3.1–3.4_

- [ ] 7. API
  - [ ] 7.1 `POST /api/summon`, `GET /api/ritual/:id` (SSE), `GET /api/export/:id`
    - _Requirements: 1.1–1.4, 4.4, 6.1_

- [ ] 8. Ritual chamber UI
  - [ ] 8.1 Program picker + paste area
    - _Requirements: 1.1, 1.3_
  - [ ] 8.2 Three-panel Altar / Tome / Vessel layout with line-linked spec rules
    - _Requirements: 2.3, 3.4_
  - [ ] 8.3 Candle row driven by SSE, hauntings list, completion state
    - _Requirements: 5.1, 5.2_
  - [ ] 8.4 Accessibility pass: contrast, text statuses, reduced motion
    - _Requirements: 5.3, 5.4_

- [ ] 9. Ship it
  - [ ] 9.1 Dockerfile (Node 20 + gnucobol, non-root), deploy, public URL
  - [ ] 9.2 README, demo video (<3 min), Kiro write-up, Devpost submission
