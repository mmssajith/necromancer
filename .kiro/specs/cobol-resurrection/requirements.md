# Requirements Document

## Introduction

Necromancer takes a legacy COBOL program, produces a plain-English specification of its
behaviour, generates an equivalent TypeScript module, and proves equivalence by running
both implementations against randomly generated inputs (property-based differential
testing). Results are presented in a Halloween "ritual chamber" UI where each passing
property lights a candle and each counterexample appears as a "haunting".

Scope for the hackathon: single-file, batch-style COBOL programs that read from stdin
(`ACCEPT`) and write to stdout (`DISPLAY`), using numeric and alphanumeric
WORKING-STORAGE fields, `COMPUTE`, `IF`, `EVALUATE`, `PERFORM VARYING` and `ROUNDED`.

## Requirements

### Requirement 1: Summon a COBOL program

**User Story:** As a modernisation engineer, I want to paste or pick a COBOL program, so
that I can start resurrecting it without any setup.

#### Acceptance Criteria

1. WHEN the user opens the app THEN the system SHALL offer the three demo programs
   (INTEREST, PAYROLL, LOANCHK) and a text area for pasting custom COBOL.
2. WHEN the user submits COBOL source THEN the system SHALL compile it with GnuCOBOL and
   report success or the compiler's error messages within 10 seconds.
3. IF the source is larger than 50 KB THEN the system SHALL reject it with a clear message.
4. WHEN compilation fails THEN the system SHALL show the compiler errors with line numbers
   and SHALL NOT proceed to translation.

### Requirement 2: Reverse-engineer a specification

**User Story:** As a modernisation engineer, I want a readable spec of what the old
program does, so that I understand its business rules before trusting any rewrite.

#### Acceptance Criteria

1. WHEN a program compiles successfully THEN the system SHALL generate a spec listing:
   inputs (with PIC clauses and value ranges), outputs, business rules, and numeric
   edge cases (truncation, rounding, overflow, unsigned fields).
2. WHEN the spec is generated THEN the system SHALL derive an input-domain description
   (type, min, max, decimal places per input line) used later by the ritual.
3. WHEN the spec is displayed THEN each business rule SHALL link to the COBOL lines it
   came from.

### Requirement 3: Resurrect as TypeScript

**User Story:** As a modernisation engineer, I want an equivalent TypeScript module, so
that I can maintain the logic with modern tooling.

#### Acceptance Criteria

1. WHEN the spec exists THEN the system SHALL generate a TypeScript module exporting
   `run(input: string[]): string[]`.
2. The generated module SHALL NOT use JavaScript floating-point arithmetic for fixed-point
   fields; it SHALL use bigint minor units or a decimal library.
3. The generated module SHALL reproduce COBOL truncation on assignment and
   round-half-away-from-zero for `ROUNDED`.
4. WHEN generation completes THEN the system SHALL type-check the module and show the
   old and new code side by side.

### Requirement 4: Perform the ritual (differential property-based testing)

**User Story:** As a tech lead, I want evidence that the TypeScript behaves exactly like
the COBOL, so that I can sign off on the migration.

#### Acceptance Criteria

1. WHEN the user starts the ritual THEN the system SHALL generate at least 200 inputs per
   property from the input-domain description, including boundary values (0, max,
   values with extra decimal places, overflow candidates).
2. FOR EACH generated input the system SHALL run the compiled COBOL binary and the
   TypeScript module and compare stdout line by line.
3. WHEN outputs differ THEN the system SHALL shrink the input to a minimal counterexample
   and report it as a haunting showing input, COBOL output and TypeScript output.
4. WHILE the ritual runs THE system SHALL stream progress to the UI in real time.
5. Each COBOL execution SHALL time out after 2 seconds and run without network access.

### Requirement 5: Ritual chamber UI

**User Story:** As a viewer of the demo, I want the verification to be both readable and
memorable, so that the result is obvious at a glance.

#### Acceptance Criteria

1. WHEN a property passes THEN its candle SHALL light; WHEN it fails THEN its candle
   SHALL turn red and the haunting SHALL be listed beneath it.
2. WHEN the ritual completes with zero hauntings THEN the system SHALL show a
   "Resurrection complete" state with the total number of inputs checked.
3. The UI SHALL meet WCAG AA contrast and SHALL NOT rely on colour alone (each candle has
   a text status).
4. WHERE the user prefers reduced motion THE system SHALL disable flicker animations.

### Requirement 6: Export the resurrection

**User Story:** As a modernisation engineer, I want to take the results with me, so that
I can use them in my real project.

#### Acceptance Criteria

1. WHEN the ritual completes THEN the user SHALL be able to download a zip containing the
   spec (Markdown), the TypeScript module and the generated equivalence test file.
