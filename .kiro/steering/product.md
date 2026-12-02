---
inclusion: always
---

# Product: Necromancer

Necromancer resurrects legacy COBOL programs as modern, tested TypeScript, and proves
the resurrection is faithful.

## The problem
Banks, insurers and governments still run billions of lines of COBOL. The people who
wrote it have retired, the specs are lost, and every rewrite risks silently changing
behaviour (rounding, truncation, overflow). Rewrites fail not because the new code is
hard to write, but because nobody can prove it does the same thing as the old code.

## The promise
1. **Summon** – paste a COBOL program. Necromancer reads it and writes a plain-English
   spec of what it does (inputs, outputs, business rules, edge cases).
2. **Resurrect** – it generates an equivalent TypeScript module.
3. **Prove** – it runs the original COBOL (compiled with GnuCOBOL) and the new
   TypeScript side by side on hundreds of randomly generated inputs (property-based
   differential testing). Every agreeing property lights a candle. Any disagreement is
   shown as a "haunting": the exact input, the old output and the new output.

## Audience
Engineers and tech leads on legacy-modernisation projects; secondarily, students
learning why COBOL numeric semantics are tricky.

## Tone and theme
Halloween / necromancy, but the theme must always serve function:
- candles = passing properties, extinguished/red candles = failures
- "haunting" = a counterexample found by the property tests
- "ritual" = the verification run
Never let the theme hide information an engineer needs (exact values, diffs, logs).

## Non-goals (for the hackathon)
- Full COBOL language coverage (no files/VSAM, CICS, DB2, COPY books beyond the basics)
- Production-grade sandboxing for arbitrary uploaded programs
