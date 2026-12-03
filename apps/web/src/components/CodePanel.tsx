import { useEffect, useRef, type ReactNode } from "react";
import styles from "../App.module.css";

interface Props {
  id: string;
  title: string;
  subtitle?: ReactNode;
  code: string;
  language: string;
  highlighted?: ReadonlySet<number>;
}

/** Line-numbered source listing. Highlighted lines scroll into view. */
export function CodePanel({ id, title, subtitle, code, language, highlighted }: Props) {
  const scroller = useRef<HTMLPreElement>(null);
  const lines = code.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  const first = highlighted && highlighted.size > 0 ? Math.min(...highlighted) : undefined;

  useEffect(() => {
    const pre = scroller.current;
    if (!pre || first === undefined) return;
    const row = pre.querySelector<HTMLElement>(`[data-line="${first}"]`);
    if (row) pre.scrollTop = Math.max(0, row.offsetTop - pre.offsetTop - 40);
  }, [first]);

  const titleId = `${id}-title`;
  return (
    <section className={styles.panel} aria-labelledby={titleId}>
      <h2 className={styles.panelTitle} id={titleId}>
        {title}
        {subtitle && <span className={styles.panelSub}>{subtitle}</span>}
      </h2>
      <pre
        ref={scroller}
        className={styles.code}
        tabIndex={0}
        aria-label={`${title} source (${language}), ${lines.length} lines`}
      >
        <code>
          {lines.map((text, i) => {
            const n = i + 1;
            const on = highlighted?.has(n) ?? false;
            return (
              <span key={n} className={styles.codeLine} data-line={n} data-highlight={on}>
                <span className={styles.lineNo} aria-hidden="true">
                  {n}
                </span>
                <span>
                  {on && <span className="visually-hidden">(linked) </span>}
                  {text || " "}
                </span>
              </span>
            );
          })}
        </code>
      </pre>
    </section>
  );
}
