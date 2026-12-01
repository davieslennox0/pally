import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { LivePrice } from "./types";

/** Fetch + poll. Keeps the last good data on errors. */
export function usePoll<T>(key: string, fn: () => Promise<T>, everyMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const load = useCallback(() => fnRef.current().then((d) => { setData(d); setErr(null); })
    .catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load.")), []);
  useEffect(() => {
    setData(null);
    void load();
    if (!everyMs) return;
    const t = setInterval(() => document.visibilityState === "visible" && load(), everyMs);
    return () => clearInterval(t);
  }, [key, everyMs, load]);
  return { data, err, reload: load };
}

export function useLivePrices(): Record<string, LivePrice> {
  const { data } = usePoll("live", () => api.live().then((r) => r.prices), 3000);
  return data ?? {};
}

/** One shared fetch of the hub (games + events) per page view, refreshed every 30s. */
export function useHub() {
  return usePoll("hub", () => api.hub(), 30000);
}
