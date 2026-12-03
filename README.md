# 🕯️ Necromancer

**Bring legacy COBOL back to life as modern TypeScript, and prove the resurrection is faithful.**

Built for [Kiroween 2026](https://kiroween.devpost.com/) · Category: **Resurrection**

**Live demo:** https://necromancer-production.up.railway.app

## Why
Billions of lines of COBOL still run banks, payroll and government systems. Rewrites fail
because nobody can prove the new code behaves exactly like the old code, especially
around fixed-point rounding, truncation and overflow.

## How it works
1. **Summon:** paste a COBOL program (or pick a demo).
2. **Tome:** Necromancer writes a plain-English spec of its business rules.
3. **Resurrect:** it generates an equivalent TypeScript module.
4. **Ritual:** the original COBOL (compiled with GnuCOBOL) and the TypeScript run side by
   side on hundreds of generated inputs. Each agreeing property lights a candle. Each
   disagreement becomes a *haunting* showing the exact input and both outputs.

## Demo programs
| Program | What it shows |
|---|---|
| `INTEREST` | Yearly compound interest with `ROUNDED`. Truncation trap: `1000.005` → `1000.00` |
| `PAYROLL` | Overtime at 1.5×, tiered tax brackets via `EVALUATE` |
| `LOANCHK` | Decision table, debt-to-income ratio, `ON SIZE ERROR` |

Run one directly:
```bash
cobc -x -free -o /tmp/INTEREST samples/cobol/INTEREST.cbl
printf '1000\n5\n10\n' | /tmp/INTEREST
# BALANCE 1628.91
# INTEREST 628.91
```

## How Kiro was used
Necromancer was built spec-first in Kiro. Everything Kiro produced is committed under `.kiro/`.

- **Spec-driven development:** `.kiro/specs/cobol-resurrection/` holds the requirements (EARS-style acceptance criteria), the design, and the task list. Kiro implemented tasks 1–6 from it: the GnuCOBOL oracle, the COBOL decimal helpers, the three hand-verified demo resurrections with their equivalence tests, the ritual runner and the Bedrock LLM layer.
- **Steering:** `.kiro/steering/tech.md` encodes the COBOL numeric rules every translation must follow (truncation, `ROUNDED` half-away-from-zero, unsigned fields, overflow, `NUMVAL`) and how to run oracle tests in the dev container. `product.md` keeps the Halloween theme subordinate to engineering information.
- **Agent hooks:** `.kiro/hooks/` has an equivalence guard (re-run the matching differential test when a resurrected module changes), a no-floating-point-money check, and an oracle snapshot hook for new COBOL samples.
- **Property-based testing:** the differential tests are the product, not an afterthought. Kiro wrote them with fast-check against real GnuCOBOL output.

**What was not Kiro.** Kiro credits ran out before tasks 7–9 (API, UI, deploy). Those were finished with Claude Code, following the same spec, steering and task order. `NOTES.md` is the build log: it records what Kiro built, what the review of Kiro's output found (a compile-cache race, spec line links pointing at the wrong COBOL lines, a skipped legacy hang), and what changed afterwards.

## Run locally
GnuCOBOL 3.x is needed for the oracle. The easiest path is Docker:

```bash
docker build -t necromancer .
docker run -p 3001:3001 necromancer
# open http://localhost:3001
```

Development (Node 20+):

```bash
npm ci
npm run build                      # tsc --build + vite build
npm start                          # API + built UI on :3001
npm run dev -w @necromancer/web    # optional: Vite dev server on :5173, proxies /api
```

Tests (the oracle and equivalence tests need `cobc`, so run them in the dev container):

```bash
docker compose run --rm dev sh -c "npm ci && npx vitest run"
```

### Configuration
| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default `3001`) |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION` | Turn on live resurrection of custom programs through Amazon Bedrock. Without them, the three demos work fully and custom programs are refused with a clear message. |
| `BEDROCK_MODEL_ID` | Bedrock model for the spec and translation prompts, called through the Converse API. Default `us.amazon.nova-pro-v1:0` (Amazon Nova Pro). Any Converse text model works; use its inference profile ID (`us.`, `eu.`, `apac.` or `global.` prefix) and set `AWS_REGION` to a region in that geography. |

## Known limitations
- Supports single-file batch programs (stdin/stdout); no files, CICS or DB2.
- Uploaded COBOL runs with a 2 s timeout, an empty environment, as a non-root user, and `CALL`, `SYSTEM`, `EXEC`, file I/O and environment access are refused before compiling. This is not a production sandbox: there is no network isolation.
- LLM-generated TypeScript runs in a `node:vm` context with a time limit and only `@necromancer/decimal` importable. A VM context is not a security boundary. If you enable Bedrock on a public deployment, use an IAM key limited to `bedrock:InvokeModel` with a spending cap.
- Summoned programs live in memory; a restart forgets them.

## License
MIT. See [LICENSE](LICENSE).
