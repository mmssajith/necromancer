import type { CompilerError } from "@necromancer/oracle";

/**
 * Statements outside Necromancer's scope (single-file batch programs that use
 * ACCEPT/DISPLAY only). They are also how uploaded COBOL would reach the shell,
 * files or the environment, so they are refused before anything is compiled.
 */
const FORBIDDEN: ReadonlyArray<{ word: string; why: string }> = [
  { word: "CALL", why: "calls to other programs or the C runtime" },
  { word: "SYSTEM", why: "shell commands" },
  { word: "EXEC", why: "embedded SQL/CICS" },
  { word: "SELECT", why: "file I/O" },
  { word: "ASSIGN", why: "file I/O" },
  { word: "OPEN", why: "file I/O" },
  { word: "FD", why: "file I/O" },
  { word: "SD", why: "file I/O" },
  { word: "ENVIRONMENT-NAME", why: "environment access" },
  { word: "ENVIRONMENT-VALUE", why: "environment access" },
  { word: "ARGUMENT-VALUE", why: "command-line access" },
  { word: "ARGUMENT-NUMBER", why: "command-line access" },
];

// COBOL words may contain hyphens, so a hyphen is not a word boundary.
const PATTERN = new RegExp(
  `(?<![\\w-])(${FORBIDDEN.map((f) => f.word).join("|")})(?![\\w-])`,
  "gi",
);

// "ACCEPT x FROM ENVIRONMENT ..." / "DISPLAY x UPON ENVIRONMENT ..."
const ENV_CLAUSE = /(?<![\w-])(FROM|UPON)\s+ENVIRONMENT(?![\w-])/i;

/** Removes `*>` comments and string literals so they never trigger a match. */
function codeOnly(line: string): string {
  return line
    .replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'/g, '""')
    .replace(/\*>.*$/, "");
}

/** Returns one error per forbidden statement, with its 1-based line number. */
export function checkSupportedSubset(source: string): CompilerError[] {
  const errors: CompilerError[] = [];
  source.split(/\r?\n/).forEach((raw, index) => {
    const code = codeOnly(raw);
    for (const match of code.matchAll(PATTERN)) {
      const word = (match[1] ?? "").toUpperCase();
      const why = FORBIDDEN.find((f) => f.word === word)?.why ?? "unsupported";
      errors.push({
        line: index + 1,
        message: `${word} is not supported (${why}). Necromancer accepts single-file batch programs that use ACCEPT and DISPLAY.`,
        severity: "error",
      });
    }
    if (ENV_CLAUSE.test(code)) {
      errors.push({
        line: index + 1,
        message:
          "ENVIRONMENT access is not supported. Necromancer accepts single-file batch programs that use ACCEPT and DISPLAY.",
        severity: "error",
      });
    }
  });
  return errors;
}
