import ts from "typescript";
import vm from "node:vm";
import * as decimal from "@necromancer/decimal";

export type TsRun = (input: string[]) => string[];

/** Per-call time budget for a generated module. Matches the COBOL timeout. */
const RUN_TIMEOUT_MS = 2000;

/**
 * Turns LLM-generated TypeScript (exporting `run(input: string[]): string[]`)
 * into a callable function.
 *
 * The source is transpiled to CommonJS and evaluated in a separate VM context
 * whose only importable module is `@necromancer/decimal`. Every call runs
 * with a timeout; a module that exceeds it is treated as non-terminating,
 * which is how the ritual compares it against a COBOL timeout.
 *
 * A VM context is not a security boundary. It keeps honest generated code
 * away from `process`, `require` and the network, and stops runaway loops;
 * see the README's known limitations.
 */
export function loadTsModule(tsSource: string): TsRun {
  const { outputText } = ts.transpileModule(tsSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });

  const moduleExports: Record<string, unknown> = {};
  const context = vm.createContext(
    {
      exports: moduleExports,
      module: { exports: moduleExports },
      require: (id: string): unknown => {
        if (id === "@necromancer/decimal") return decimal;
        // Type-only imports are erased; anything else is refused.
        throw new Error(`Generated module may not import "${id}"`);
      },
    },
    { codeGeneration: { strings: false, wasm: false } },
  );

  vm.runInContext(outputText, context, {
    timeout: RUN_TIMEOUT_MS,
    filename: "resurrected.js",
  });

  const exported = (context["module"] as { exports: Record<string, unknown> }).exports;
  if (typeof exported["run"] !== "function") {
    throw new Error("Generated module does not export a run(input) function");
  }
  context["__run"] = exported["run"];

  return (input: string[]): string[] => {
    context["__input"] = [...input];
    let result: unknown;
    try {
      result = vm.runInContext("__run(__input)", context, { timeout: RUN_TIMEOUT_MS });
    } catch (err) {
      if ((err as { code?: unknown }).code === "ERR_SCRIPT_EXECUTION_TIMEOUT") {
        throw new decimal.NonTerminationError(
          `TypeScript module did not finish within ${RUN_TIMEOUT_MS} ms`,
        );
      }
      throw err;
    }
    if (!Array.isArray(result)) {
      throw new Error("run(input) must return an array of strings");
    }
    return result.map((line) => String(line));
  };
}
