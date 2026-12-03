import { useEffect, useMemo, useRef, useState } from "react";
import { fetchConfig, fetchDemos, summon, type Config, type Demo, type Summoned, type SummonFailure } from "./api.js";
import { CodePanel } from "./components/CodePanel.js";
import { Tome } from "./components/Tome.js";
import { RitualSection } from "./components/RitualSection.js";
import styles from "./App.module.css";

interface Chamber {
  cobol: string;
  summoned: Summoned;
}

function Failure({ failure }: { failure: SummonFailure }) {
  if (failure.kind === "message") {
    return (
      <div className={styles.errorBox} role="alert">
        <h3>The summoning failed</h3>
        <p>{failure.message}</p>
      </div>
    );
  }
  return (
    <div className={styles.errorBox} role="alert">
      <h3>{failure.stage === "compile" ? "GnuCOBOL could not compile this program" : "This program uses statements Necromancer does not run"}</h3>
      <ul className={styles.errorList}>
        {failure.errors.map((e, i) => (
          <li key={i}>
            {e.line > 0 ? `Line ${e.line}${e.column ? `:${e.column}` : ""}: ` : ""}
            {e.severity === "warning" ? "warning: " : ""}
            {e.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function App() {
  const [demos, setDemos] = useState<Demo[]>([]);
  const [config, setConfig] = useState<Config | null>(null);
  const [source, setSource] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<SummonFailure | null>(null);
  const [chamber, setChamber] = useState<Chamber | null>(null);
  const [selectedRule, setSelectedRule] = useState<number | null>(null);
  const [previewRule, setPreviewRule] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const chamberRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchDemos()
      .then((list) => {
        setDemos(list);
        if (list[0]) setSource((current) => current || list[0]!.source);
      })
      .catch(() => setFailure({ kind: "message", message: "Could not load the demo programs." }));
    fetchConfig().then(setConfig).catch(() => undefined);
  }, []);

  const activeDemo = demos.find((d) => d.source.trim() === source.trim())?.name ?? null;

  const onSummon = async (): Promise<void> => {
    setPending(true);
    setFailure(null);
    setAnnouncement("Summoning…");
    const result = await summon(source);
    setPending(false);
    if (!result.ok) {
      setChamber(null);
      setFailure(result.failure);
      setAnnouncement("The summoning failed.");
      return;
    }
    setChamber({ cobol: source, summoned: result.value });
    setSelectedRule(null);
    setPreviewRule(null);
    setAnnouncement(`${result.value.spec.name} summoned. Spec and TypeScript are ready. Begin the ritual to prove them.`);
    requestAnimationFrame(() => chamberRef.current?.focus());
  };

  const rule = previewRule ?? selectedRule;
  const highlighted = useMemo(
    () => new Set(rule !== null ? chamber?.summoned.spec.businessRules[rule]?.cobolLines ?? [] : []),
    [rule, chamber],
  );

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>🕯️ Necromancer</h1>
        <p className={styles.tagline}>Resurrect legacy COBOL as TypeScript, then prove the resurrection is faithful.</p>
      </header>

      <ol className={styles.steps} aria-label="How it works">
        <li>
          <strong>1 Summon</strong> compile with GnuCOBOL
        </li>
        <li>
          <strong>2 Tome</strong> plain-English spec
        </li>
        <li>
          <strong>3 Vessel</strong> equivalent TypeScript
        </li>
        <li>
          <strong>4 Ritual</strong> differential property tests
        </li>
      </ol>

      <main>
        <section className={styles.panel} aria-labelledby="summon-title">
          <h2 className={styles.panelTitle} id="summon-title">
            Summon a program
          </h2>
          <div className={styles.summon}>
            <div className={styles.demoRow} role="group" aria-label="Demo programs">
              {demos.map((demo) => (
                <button
                  key={demo.name}
                  type="button"
                  className={styles.demoButton}
                  aria-pressed={activeDemo === demo.name}
                  onClick={() => setSource(demo.source)}
                >
                  <span className={styles.demoName}>{demo.name}</span>
                  <span className={styles.demoDesc}>{demo.description}</span>
                </button>
              ))}
            </div>

            <label className={styles.label} htmlFor="cobol-source">
              COBOL source <span className={styles.panelSub}>(free format, ACCEPT/DISPLAY only, up to 50 KB)</span>
            </label>
            <textarea
              id="cobol-source"
              className={styles.textarea}
              value={source}
              spellCheck={false}
              onChange={(e) => setSource(e.target.value)}
              aria-describedby="source-hint"
            />
            <div className={styles.actions}>
              <button type="button" className={styles.primary} onClick={() => void onSummon()} disabled={pending || source.trim() === ""}>
                {pending ? "Summoning…" : "Summon"}
              </button>
              <p className={styles.hint} id="source-hint">
                {activeDemo
                  ? `${activeDemo} is a demo: its spec and TypeScript are precomputed, and the ritual runs live.`
                  : config?.liveResurrection
                    ? "Custom programs go through the LLM: spec, then TypeScript, then a type-check."
                    : "Custom programs need LLM credentials, which this deployment does not have. The demos work fully."}
              </p>
            </div>
            {failure && <Failure failure={failure} />}
          </div>
        </section>

        {chamber && (
          <div ref={chamberRef} tabIndex={-1} aria-label={`Ritual chamber for ${chamber.summoned.spec.name}`}>
            <div className={styles.chamber}>
              <CodePanel id="altar" title="The Altar" subtitle="original COBOL" code={chamber.cobol} language="COBOL" highlighted={highlighted} />
              <Tome
                spec={chamber.summoned.spec}
                selectedRule={selectedRule}
                onSelectRule={setSelectedRule}
                onPreviewRule={setPreviewRule}
              />
              <CodePanel
                id="vessel"
                title="The Vessel"
                subtitle={
                  <>
                    TypeScript · <span className={`${styles.badge} ${styles.badgePass}`}>tsc ✓</span>{" "}
                    {chamber.summoned.precomputed && <span className={styles.badge}>precomputed</span>}
                  </>
                }
                code={chamber.summoned.tsSource}
                language="TypeScript"
              />
            </div>
            <RitualSection key={chamber.summoned.id} summoned={chamber.summoned} announce={setAnnouncement} />
          </div>
        )}
      </main>

      <div className="visually-hidden" aria-live="polite" role="status">
        {announcement}
      </div>

      <footer className={styles.footer}>
        Built for Kiroween 2026. Uploaded COBOL runs with a 2 s timeout, an empty environment and no CALL, file or environment
        access, but this is not a production sandbox.
      </footer>
    </div>
  );
}
