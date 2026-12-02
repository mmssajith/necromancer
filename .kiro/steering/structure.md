---
inclusion: always
---

# Project structure

```
necromancer/
├── .kiro/
│   ├── steering/            # product, tech, structure (this file)
│   ├── specs/               # spec-driven features
│   └── hooks/               # agent hooks
├── apps/
│   ├── api/                 # Fastify server: /api/summon, /api/ritual (SSE)
│   └── web/                 # Vite + React "ritual chamber" UI
├── packages/
│   ├── oracle/              # compile + run COBOL with GnuCOBOL (child_process)
│   ├── llm/                 # LLM interface + Bedrock implementation
│   ├── ritual/              # differential property-based test runner (fast-check)
│   └── resurrected/         # generated TypeScript translations + equivalence tests
├── samples/
│   └── cobol/               # demo programs: INTEREST, PAYROLL, LOANCHK
├── Dockerfile
└── README.md
```

## Rules
- `packages/*` must not import from `apps/*`.
- The oracle package is the only place that spawns processes.
- Sample COBOL programs are read-only fixtures; never edit them to make tests pass.
