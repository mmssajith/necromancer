import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, writeFile, unlink, access, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type CompilerError = {
  line: number;
  column?: number;
  message: string;
  severity: "error" | "warning";
};

export type CompileResult =
  | { ok: true; binaryPath: string }
  | { ok: false; errors: CompilerError[] };

const CACHE_DIR = join(tmpdir(), "necromancer-cache");
const SRC_DIR = join(tmpdir(), "necromancer-src");
const COMPILE_TIMEOUT_MS = 10_000;

async function ensureDirs(): Promise<void> {
  await mkdir(CACHE_DIR, { recursive: true });
  await mkdir(SRC_DIR, { recursive: true });
}

function sha256(source: string): string {
  return createHash("sha256").update(source, "utf8").digest("hex");
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Parse GnuCOBOL stderr output into structured CompilerError objects.
 *
 * GnuCOBOL formats errors as:
 *   filename:line: error: message
 *   filename:line:col: warning: message
 *
 * Example:
 *   prog.cbl:12: error: undefined data-name 'FOO'
 *   prog.cbl:5:10: warning: implicit BINARY-CHAR for 'BAR'
 */
export function parseCompilerErrors(stderr: string): CompilerError[] {
  const errors: CompilerError[] = [];

  // Match: <anything>:<line>: <severity>: <message>
  //     or <anything>:<line>:<col>: <severity>: <message>
  const lineRe =
    /^[^:]+:(\d+)(?::(\d+))?:\s*(error|warning|note):\s*(.+)$/;

  for (const rawLine of stderr.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    const match = line.match(lineRe);
    if (!match) continue;

    const [, lineStr = "0", colStr, severityRaw, message = ""] = match;
    const severity = severityRaw === "warning" ? "warning" : "error";

    const error: CompilerError = {
      line: parseInt(lineStr, 10),
      message: message.trim(),
      severity,
    };
    if (colStr !== undefined) {
      error.column = parseInt(colStr, 10);
    }

    errors.push(error);
  }

  return errors;
}

/**
 * Compile COBOL source with GnuCOBOL (cobc -x -free).
 * Writes source to a temp dir; caches binaries by SHA-256 of source.
 * Returns the binary path on success, or structured compiler errors on failure.
 */
export async function compile(source: string): Promise<CompileResult> {
  const hash = sha256(source);

  // Concurrent compiles of the same source share one cobc run.
  const pending = inFlight.get(hash);
  if (pending) return pending;

  const job = compileUncached(hash, source).finally(() => inFlight.delete(hash));
  inFlight.set(hash, job);
  return job;
}

const inFlight = new Map<string, Promise<CompileResult>>();

async function compileUncached(hash: string, source: string): Promise<CompileResult> {
  await ensureDirs();

  const binaryPath = join(CACHE_DIR, hash);

  // Return cached binary if it exists. The binary only appears at this path
  // via an atomic rename, so it is never half-written.
  if (await exists(binaryPath)) {
    return { ok: true, binaryPath };
  }

  // GnuCOBOL rejects source file base names longer than 31 chars; use 28 hex chars.
  // A per-call suffix keeps separate processes from clobbering each other's files.
  const unique = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const srcPath = join(SRC_DIR, unique, `${hash.slice(0, 28)}.cbl`);
  const tmpBinaryPath = `${binaryPath}.${unique}.tmp`;
  await mkdir(join(SRC_DIR, unique), { recursive: true });

  try {
    await writeFile(srcPath, source, "utf8");

    try {
      await execFileAsync(
        "cobc",
        ["-x", "-free", "-o", tmpBinaryPath, srcPath],
        { timeout: COMPILE_TIMEOUT_MS }
      );

      await rename(tmpBinaryPath, binaryPath);
      return { ok: true, binaryPath };
    } catch (err: unknown) {
      const execErr = err as {
        code?: number | string;
        stderr?: string;
        killed?: boolean;
        signal?: string;
      };

      // Timed out
      if (execErr.killed || execErr.signal === "SIGTERM") {
        return {
          ok: false,
          errors: [
            {
              line: 0,
              message: `Compilation timed out after ${COMPILE_TIMEOUT_MS / 1000} seconds`,
              severity: "error",
            },
          ],
        };
      }

      const stderr = execErr.stderr ?? "";
      const errors = parseCompilerErrors(stderr);

      if (errors.length > 0) {
        return { ok: false, errors };
      }

      // Fallback: no parseable errors but cobc exited non-zero
      return {
        ok: false,
        errors: [
          {
            line: 0,
            message: stderr.trim() || "Compilation failed with an unknown error",
            severity: "error",
          },
        ],
      };
    }
  } finally {
    // Clean up temp source file; ignore errors (file may not exist on early failure)
    await rm(join(SRC_DIR, unique), { recursive: true, force: true }).catch(() => undefined);
    await unlink(tmpBinaryPath).catch(() => undefined);
  }
}
