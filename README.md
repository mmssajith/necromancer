# 🕯️ Necromancer

**Bring legacy COBOL back to life as modern TypeScript, and prove the resurrection is faithful.**

Built for [Kiroween 2026](https://kiroween.devpost.com/) · Category: **Resurrection**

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
_(Fill in as you build. Judges weigh this heavily.)_
- **Spec-driven development:** `.kiro/specs/cobol-resurrection/` (requirements → design → tasks)
- **Steering:** `.kiro/steering/` encodes the COBOL numeric rules every translation must follow
- **Agent hooks:** `.kiro/hooks/` covers the equivalence guard, the no-floating-point-money check and oracle snapshots
- **Property-based testing:** differential tests are the core of the product, not an afterthought
- **MCP:** _(e.g. docs/search servers used while building)_

## Run locally
_(To be completed in task 9.)_

## Known limitations
- Supports single-file batch programs (stdin/stdout); no files, CICS or DB2.
- Uploaded COBOL runs with a timeout and no network, but this is not a production sandbox.

## License
MIT. See [LICENSE](LICENSE).
