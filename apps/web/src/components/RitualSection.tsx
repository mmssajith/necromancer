import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import type { RitualEvent } from "@necromancer/ritual";
import type { Summoned } from "../api.js";
import { initialRitual, ritualReducer, STATUS_TEXT, type RitualState } from "../ritual.js";
import { Ritual } from "./Ritual.js";

const RUNS_PER_PROPERTY = 200;
/** Reconnect attempts after a dropped stream before giving up. */
const MAX_RETRIES = 2;

interface Props {
  summoned: Summoned;
  announce: (text: string) => void;
}

/**
 * Owns one program's ritual: the SSE stream and the candle state. Keyed by
 * program id, so summoning another program starts from a clean row.
 */
export function RitualSection({ summoned, announce }: Props) {
  const outputNames = useMemo(() => summoned.spec.outputs.map((o) => o.name), [summoned]);
  const reducer = useMemo(() => ritualReducer(outputNames), [outputNames]);
  const [state, dispatch] = useReducer(reducer, outputNames, initialRitual);
  const stream = useRef<EventSource | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      clearTimeout(retryTimer.current);
      stream.current?.close();
    },
    [],
  );

  const open = useCallback(
    (attempt: number) => {
      stream.current?.close();
      dispatch({ type: "start" });
      const es = new EventSource(`/api/ritual/${summoned.id}`);
      stream.current = es;
      let finished = false;
      es.onmessage = (msg: MessageEvent<string>) => {
        const event = JSON.parse(msg.data) as RitualEvent | { type: "error"; message: string };
        if (event.type === "error") {
          finished = true;
          es.close();
          dispatch({ type: "error", message: event.message });
          return;
        }
        dispatch({ type: "event", event });
        if (event.type === "complete") {
          finished = true;
          es.close();
        }
      };
      es.onerror = () => {
        // Never let EventSource reconnect on its own: a reconnect restarts the
        // ritual server-side. Retry explicitly a couple of times instead, so a
        // flaky network does not end the demo.
        es.close();
        if (finished) return;
        if (attempt < MAX_RETRIES) {
          announce("Connection dropped. Restarting the ritual.");
          retryTimer.current = setTimeout(() => open(attempt + 1), 1000);
          return;
        }
        dispatch({
          type: "error",
          message:
            "Lost the connection to the ritual. The server may be busy (try again), or it restarted (summon the program again).",
        });
      };
    },
    [summoned.id, announce],
  );

  const start = useCallback(() => {
    clearTimeout(retryTimer.current);
    announce("The ritual has begun.");
    open(0);
  }, [open, announce]);

  // Screen-reader announcements for verdicts (colour is never the only signal).
  const previous = useRef<RitualState | null>(null);
  useEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (!before || state.phase === "idle") return;
    for (const candle of state.candles) {
      const old = before.candles.find((c) => c.property === candle.property);
      if (old && old.status !== candle.status && (candle.status === "lit" || candle.status === "failed")) {
        announce(`Candle ${candle.label}: ${STATUS_TEXT[candle.status]}.`);
      }
    }
    if (before.phase !== "complete" && state.phase === "complete") {
      announce(
        state.hauntings.length === 0
          ? `Resurrection complete. ${state.runs} checks, no hauntings.`
          : `Ritual finished with ${state.hauntings.length} hauntings.`,
      );
    }
  }, [state, announce]);

  return (
    <Ritual
      state={state}
      canStart={true}
      onStart={start}
      exportUrl={`/api/export/${summoned.id}`}
      inputCount={RUNS_PER_PROPERTY}
    />
  );
}
