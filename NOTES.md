# Build notes

Running log for the Kiro write-up and blog post. One line per event: what happened, which
Kiro feature was involved, and what it caught or changed.

## Repo rules check
- Repo is public, GitHub detects the MIT license, and `.kiro/` (steering, specs, hooks) is committed at the root and not gitignored.

## GnuCOBOL ground truth (GnuCOBOL 3.1.2, `cobc -x -free`)
These are the real outputs of the samples on edge inputs. They are what the TypeScript must reproduce.

- **Truncation trap:** `INTEREST 1000.005 5 10` gives `BALANCE 1628.91` (same as `1000`). `1000.009` truncates to `1000.00`, not rounded.
- **Unsigned fields drop the sign:** `INTEREST -1000 5 1` gives `BALANCE 1050.00`. `PAYROLL -10 10` gives `GROSS 100.00`.
- **High-order truncation on input:** `INTEREST 1234567890 5 1` stores principal `234567890.00` (PIC 9(9)V99).
- **ACCEPT into PIC X(20):** inputs longer than 20 chars are cut to 20 before `NUMVAL`.
- **NUMVAL:** accepts surrounding spaces, a leading `+`, or a trailing `-`. Invalid text (`abc`, `1,000`) gives 0.
- **Integer fields truncate decimals:** `YEARS 3.7` gives 3 years. `SCORE 1000` gives `000` (PIC 9(3)), so the result is `DENIED R01`.
- **Overflow wraps silently** without `ON SIZE ERROR`: `INTEREST 999999999.99 99.9999 98` gives `BALANCE 44512557826.36`, which is the true value mod 10^11.
- **`ON SIZE ERROR` fires:** `LOANCHK 700 1 9999999.99 5` gives `DTI 999.99`.
- **Legacy hang found:** `INTEREST` with `YEARS = 99` never terminates. `WS-I PIC 9(2)` wraps from 99 to 00, so `UNTIL WS-I > WS-YEARS` is never true. The oracle times out. The TypeScript has to model this as non-termination, not "fix" it.

## Handover: Kiro → Claude Code (2026-12-03)
Kiro built tasks 1–6 (spec-driven, with steering and hooks). Kiro credits ran out before tasks 7–9, so the rest was finished with Claude Code, following the same spec, steering rules and task order.

- **Review of Kiro's output:** `tsc --build` failed with 29 errors. The demo specs in `packages/resurrected` had drifted from `ProgramSpecSchema` (integer inputs missing `scale`, outputs as strings instead of `{name, description, picClause}`). Fixed the data, not the schema.
- **Oracle race (task 2):** parallel test files compiling the same sample hit `spawn ETXTBSY` / `EACCES`: `compile()` returned the cached path while `cobc` was still writing it. Fix: compile to a temp file, atomic `rename`, and share in-flight compiles per source hash. 11 failing tests → 0. The same race would have hit production when two visitors summon the same demo.
- **Stale builds:** vitest resolved workspace packages through `dist/`, so tests could run old code. Added vitest aliases to `src/`; every package now exports `dist/` for plain Node.
- **Legacy hang modelled, not skipped:** the INTEREST equivalence test skipped `YEARS = 99` (COBOL never ends). Per the ground truth above, `interest.ts` now throws `NonTerminationError` there, and the ritual counts "COBOL timed out + TS threw NonTerminationError" as agreement.
- **Ritual speed:** each hang costs the 2 s timeout, and ~17% of boundary-biased inputs hit `YEARS = 99`. Kiro's runner paid that once per property (4 candles × ~33 hangs × 2 s). The runner now reuses one seed for all properties, memoises COBOL runs, and pre-warms them 4 at a time.
- **Task 7 (API), Claude Code:** Kiro's draft ran LLM output with `new Function()` on raw TypeScript (type annotations would throw), showed a placeholder instead of the demo TypeScript, wrote SSE without `reply.hijack()`, and exported an equivalence test that only checked `Array.isArray`. Rewrote as `buildApp()` with: TypeScript transpile + `node:vm` context (2 s per call, only `@necromancer/decimal` importable, runaway loop → `NonTerminationError`); demo matching by normalised source instead of a client-sent name; a real fast-check differential test in the export zip (compiles the `.cbl` with `cobc`); bounded program store, 4 concurrent rituals, rate-limited `/api/summon`.
- **Trust boundary found while writing the API:** uploaded COBOL runs as the same user as the server, so `CALL "SYSTEM"` or a file `SELECT` on `/proc/1/environ` could read the LLM credentials even though `execute()` passes an empty env. `/api/summon` now refuses `CALL`, `SYSTEM`, `EXEC`, file I/O and environment access (they are out of scope anyway), with line numbers, before compiling.
- **End-to-end proof:** `apps/api/src/app.test.ts` summons each demo (with CRLF line endings), runs the full 200-input ritual over SSE (0 hauntings for all three) and checks the zip. A fake LLM that returns a naive float + `Math.round` INTEREST translation produces hauntings, which is the product working as intended.
- **Spec line links were wrong (Req 2.3), found while building the Tome:** every `cobolLines` entry in Kiro's three demo specs pointed a few lines off (e.g. INTEREST's compounding rule linked to `END-PERFORM … DISPLAY`). Corrected all 13 rules against the sources and added a test that every linked line exists and is non-blank.
- **Task 8 (UI), Claude Code:** Vite + React, plain CSS modules. Altar / Tome / Vessel panels; selecting a business rule highlights and scrolls to its COBOL lines. One candle per property, named from the spec outputs ("Terminates alike", BALANCE, INTEREST), each with a text status (Waiting / Testing… / ✓ Passed / ✗ Haunted), a progressbar with `aria-valuetext`, and a polite live region announcing verdicts. Hauntings show the shrunk input and a line-by-line COBOL vs TypeScript table with "≠ differs" text. Theme tokens are AA-checked; `prefers-reduced-motion` turns off the flicker. The ritual reducer is a pure function with unit tests.
- **Task 9.1:** production `Dockerfile` (node:20-bookworm-slim + `gnucobol3`, runs as `node`). Verified in the built image: `cobc` 3.1.2, INTEREST ritual 600 checks / 0 hauntings in 10.5 s, zip export, and the UI in Chrome (summon, rule → line highlight, candles, verdict, compile errors with line numbers).
- **Deploy (task 9.1):** Railway project `necromancer`, built from the repo's `Dockerfile`, live at https://necromancer-production.up.railway.app. `PORT` is pinned to 3001 to match the domain's target port. All three demo rituals pass in production (INTEREST 600 checks in ~13 s, PAYROLL and LOANCHK 800 checks in ~2 s). Live resurrection of custom programs is off until Bedrock credentials are set.
- **SSE disconnect fix:** the ritual's abort listened on `request.raw` "close", which on Node 16+ can fire once the request body is consumed. It now listens on the response socket.
- **Found in production, not in tests:** an INTEREST ritual reported `runs: 200` and only the termination candle. The runner probed the output line count with the first generated input; when that input was `YEARS = 99` it timed out with no stdout, so no output-line candles were created. The seed is time-based, so CI happened to miss it. The probe now uses the first input that terminates normally; a regression test mocks a hanging first run.
- **Flaky client networks:** from the build machine, some requests to Railway never arrived and one ritual stream dropped after 0.5 s (server logs show it aborted at 1.5 s instead of the usual ~14 s). The UI now retries a dropped stream up to twice before it shows an error, because an automatic EventSource reconnect would silently restart the ritual.
- **LLM switched to Amazon Nova:** the Bedrock layer used `InvokeModel` with Claude's request format, and the default model ID (Claude 3.5 Sonnet v2) is retired. It now uses the Converse API, which has one request shape for every Bedrock model, and defaults to `us.amazon.nova-pro-v1:0`; `BEDROCK_MODEL_ID` still overrides it. Reasoning blocks are ignored and a reply cut off at the token limit is reported instead of parsed. Bedrock errors (model access, IAM, throttling) now return a 502 naming the AWS error, not a bare 500.

## Nova spec parsing (text inputs, blind retry)
- Amazon Nova Pro left `min`, `max` and `scale` out of a text (`PIC X`) input, and the spec failed validation. Those fields only bound numeric inputs; the ritual ignores them for text. The schema now requires them for `decimal` and `integer` inputs only, and fills 0 for text.
- The spec retry resent the same request at temperature 0, so it got the same invalid answer back. The retry now sends the model its previous answer and the validation errors, and asks for corrected JSON.
