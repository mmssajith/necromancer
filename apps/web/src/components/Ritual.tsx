import type { Candle, Haunting, RitualState } from "../ritual.js";
import { STATUS_TEXT } from "../ritual.js";
import styles from "../App.module.css";

function CandleView({ candle }: { candle: Candle }) {
  return (
    <li className={styles.candle} data-status={candle.status}>
      <span className={styles.candleArt} aria-hidden="true">
        <span className={styles.flame} />
        <span className={styles.wick} />
        <span className={styles.wax} />
      </span>
      <span className={styles.candleLabel}>{candle.label}</span>
      <span className={styles.candleStatus}>
        {candle.status === "lit" ? "✓ " : candle.status === "failed" ? "✗ " : ""}
        {STATUS_TEXT[candle.status]}
      </span>
    </li>
  );
}

function HauntingView({ haunting }: { haunting: Haunting }) {
  const rows = Math.max(haunting.cobol.length, haunting.ts.length);
  return (
    <article className={styles.haunting}>
      <h3>Haunting: {haunting.label}</h3>
      <div className={styles.hauntingGrid}>
        <div>
          <h4>Minimal input (stdin)</h4>
          {haunting.input.length === 0 ? (
            <p className={styles.mono}>(no input)</p>
          ) : (
            <ol className={styles.inputList}>
              {haunting.input.map((line, i) => (
                <li key={i}>{JSON.stringify(line)}</li>
              ))}
            </ol>
          )}
        </div>
        <div>
          <h4>Output, line by line</h4>
          <table className={`${styles.table} ${styles.diff}`}>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">COBOL (truth)</th>
                <th scope="col">TypeScript</th>
                <th scope="col">Match</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }, (_, i) => {
                const c = haunting.cobol[i];
                const t = haunting.ts[i];
                const same = c === t;
                return (
                  <tr key={i} className={same ? undefined : styles.diffBad}>
                    <td>{i + 1}</td>
                    <td>{c ?? "(none)"}</td>
                    <td>{t ?? "(none)"}</td>
                    <td>{same ? "same" : <span className={styles.diffMark}>≠ differs</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </article>
  );
}

interface Props {
  state: RitualState;
  canStart: boolean;
  onStart: () => void;
  exportUrl: string;
  inputCount: number;
}

export function Ritual({ state, canStart, onStart, exportUrl, inputCount }: Props) {
  const { phase, candles, hauntings, progress } = state;
  const percent = progress.total > 0 ? Math.round((progress.run / progress.total) * 100) : 0;
  const running = phase === "running";
  const passed = phase === "complete" && hauntings.length === 0;

  return (
    <section className={`${styles.panel} ${styles.ritual}`} aria-labelledby="ritual-title" aria-busy={running}>
      <div className={styles.ritualHead}>
        <div>
          <h2 id="ritual-title">The Ritual</h2>
          <p className={styles.hint}>
            COBOL (GnuCOBOL) and TypeScript run side by side on {inputCount} generated inputs per candle, biased
            toward zero, maximums, overflow and extra decimals. Each candle is one property.
          </p>
        </div>
        <button type="button" className={styles.primary} onClick={onStart} disabled={!canStart || running}>
          {running ? "Ritual in progress…" : phase === "idle" ? "Begin the ritual" : "Perform it again"}
        </button>
      </div>

      <ul className={styles.candles} aria-label="Candles, one per property">
        {candles.map((candle) => (
          <CandleView key={candle.property} candle={candle} />
        ))}
      </ul>

      {phase !== "idle" && (
        <div className={styles.progress}>
          <div
            className={styles.progressTrack}
            role="progressbar"
            aria-label="Ritual progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={`${progress.run} of ${progress.total} checks`}
          >
            <div className={styles.progressFill} style={{ width: `${percent}%` }} />
          </div>
          <span className={styles.progressText}>
            {progress.run.toLocaleString()} / {progress.total.toLocaleString()} checks · {hauntings.length}{" "}
            {hauntings.length === 1 ? "haunting" : "hauntings"}
          </span>
        </div>
      )}

      {phase === "error" && (
        <div className={styles.errorBox} role="alert">
          <h3>The ritual was interrupted</h3>
          <p>{state.error}</p>
        </div>
      )}

      {phase === "complete" && (
        <div className={`${styles.verdict} ${passed ? styles.verdictPass : styles.verdictFail}`}>
          <div>
            <h3>{passed ? "Resurrection complete" : `${hauntings.length} ${hauntings.length === 1 ? "haunting" : "hauntings"} found`}</h3>
            <p>
              {state.runs.toLocaleString()} checks across {candles.length} properties,{" "}
              {passed ? "and the TypeScript agreed with the COBOL every time." : "and the TypeScript disagreed with the COBOL. Details below."}
            </p>
          </div>
          <a className={styles.secondary} href={exportUrl} download>
            Download the resurrection (.zip)
          </a>
        </div>
      )}

      {hauntings.length > 0 && (
        <div className={styles.hauntings}>
          {hauntings.map((h, i) => (
            <HauntingView key={`${h.property}-${i}`} haunting={h} />
          ))}
        </div>
      )}
    </section>
  );
}
