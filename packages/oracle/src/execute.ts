import { spawn } from "node:child_process";

export type ExecuteResult = {
  stdout: string[];
  exitCode: number;
  timedOut: boolean;
};

const OUTPUT_CAP_BYTES = 65_536; // 64 KB

/**
 * Execute a compiled COBOL binary with the given stdin lines.
 *
 * - Runs with an empty environment (`env: {}`).
 * - Writes `stdinLines` joined by `\n` to stdin, then closes it.
 * - Caps stdout collection at 64 KB; stops accumulating once reached (does not kill).
 * - Kills the process and sets `timedOut: true` if it exceeds `timeoutMs`.
 * - Splits stdout by newlines and trims trailing empty lines.
 * - Returns the exit code from the process close event, or `1` if killed.
 */
export async function execute(
  binaryPath: string,
  stdinLines: string[],
  timeoutMs = 2000
): Promise<ExecuteResult> {
  return new Promise((resolve) => {
    const child = spawn(binaryPath, [], {
      env: {},
      stdio: ["pipe", "pipe", "pipe"],
    });

    let timedOut = false;
    let totalBytes = 0;
    const chunks: Buffer[] = [];

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      if (totalBytes >= OUTPUT_CAP_BYTES) return;

      const remaining = OUTPUT_CAP_BYTES - totalBytes;
      if (chunk.length > remaining) {
        chunks.push(chunk.subarray(0, remaining));
        totalBytes = OUTPUT_CAP_BYTES;
      } else {
        chunks.push(chunk);
        totalBytes += chunk.length;
      }
    });

    child.on("close", (code) => {
      clearTimeout(timer);

      const raw = Buffer.concat(chunks).toString("utf8");
      const lines = raw.split("\n");

      // Trim trailing empty lines
      while (lines.length > 0 && lines[lines.length - 1]?.trim() === "") {
        lines.pop();
      }

      resolve({
        stdout: lines,
        exitCode: code ?? 1,
        timedOut,
      });
    });

    // Write stdin then close
    const input = stdinLines.join("\n");
    if (input.length > 0) {
      child.stdin.write(input, "utf8");
    }
    child.stdin.end();
  });
}
