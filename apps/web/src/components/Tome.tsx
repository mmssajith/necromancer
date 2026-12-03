import type { ProgramSpec } from "../api.js";
import styles from "../App.module.css";

/** "29, 30, 31, 33" → "Lines 29–31, 33" */
export function formatLines(lines: number[]): string {
  const sorted = [...new Set(lines)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (const n of [...sorted.slice(1), Number.NaN]) {
    if (start === undefined || prev === undefined) break;
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    parts.push(start === prev ? `${start}` : `${start}–${prev}`);
    start = n;
    prev = n;
  }
  if (parts.length === 0) return "No line reference";
  return `${sorted.length === 1 ? "Line" : "Lines"} ${parts.join(", ")}`;
}

interface Props {
  spec: ProgramSpec;
  selectedRule: number | null;
  onSelectRule: (index: number | null) => void;
  onPreviewRule: (index: number | null) => void;
}

/** The generated specification. Each business rule links to its COBOL lines. */
export function Tome({ spec, selectedRule, onSelectRule, onPreviewRule }: Props) {
  return (
    <section className={styles.panel} aria-labelledby="tome-title">
      <h2 className={styles.panelTitle} id="tome-title">
        The Tome <span className={styles.panelSub}>spec · {spec.name}</span>
      </h2>
      <div className={styles.tome}>
        <p>{spec.description}</p>

        <div>
          <h3>Inputs (stdin, one per line)</h3>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Name</th>
                <th scope="col">Kind</th>
                <th scope="col">Range</th>
              </tr>
            </thead>
            <tbody>
              {spec.inputs.map((input, i) => (
                <tr key={input.name}>
                  <td>{i + 1}</td>
                  <td className={styles.mono}>{input.name}</td>
                  <td>
                    {input.kind}
                    {input.kind === "decimal" ? `, ${input.scale} dp` : ""}
                  </td>
                  <td className={styles.mono}>
                    {input.kind === "text" ? `≤ ${input.maxLength ?? "?"} chars` : `${input.min} … ${input.max}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <h3>Outputs (stdout)</h3>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Line</th>
                <th scope="col">PIC</th>
                <th scope="col">Meaning</th>
              </tr>
            </thead>
            <tbody>
              {spec.outputs.map((output) => (
                <tr key={output.name}>
                  <td className={styles.mono}>{output.name}</td>
                  <td className={styles.mono}>{output.picClause}</td>
                  <td>{output.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <h3 id="rules-title">Business rules</h3>
          <p className={styles.hint}>Select a rule to highlight its lines in the Altar.</p>
          <ol className={styles.rules} aria-labelledby="rules-title">
            {spec.businessRules.map((rule, i) => (
              <li key={i}>
                <button
                  type="button"
                  className={styles.ruleButton}
                  aria-pressed={selectedRule === i}
                  onClick={() => onSelectRule(selectedRule === i ? null : i)}
                  onMouseEnter={() => onPreviewRule(i)}
                  onMouseLeave={() => onPreviewRule(null)}
                  onFocus={() => onPreviewRule(i)}
                  onBlur={() => onPreviewRule(null)}
                >
                  {i + 1}. {rule.description}
                  <span className={styles.ruleLines}>{formatLines(rule.cobolLines)}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>

        <div>
          <h3>Numeric edge cases</h3>
          <ul className={styles.edgeList}>
            {spec.numericEdgeCases.map((edge) => (
              <li key={edge}>{edge}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
