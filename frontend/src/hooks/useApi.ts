import { useEffect, useRef, useState } from "react";
import { get, post } from "../services/api";

export interface Async<T> { data: T | null; loading: boolean; error: string | null; reload: () => void }

export function useGet<T = any>(path: string | null, deps: any[] = []): Async<T> {
  const [s, setS] = useState<{ data: T | null; loading: boolean; error: string | null }>({ data: null, loading: !!path, error: null });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!path) return; let alive = true;
    setS(p => ({ ...p, loading: true, error: null }));
    get<T>(path, { cache: true }).then(d => alive && setS({ data: d, loading: false, error: null })).catch(e => alive && setS({ data: null, loading: false, error: String(e.message || e) }));
    return () => { alive = false; };
  }, [path, n, ...deps]);
  return { ...s, reload: () => setN(x => x + 1) };
}

/** POST that re-runs (debounced) whenever `body` changes; keeps previous data visible while updating. */
export function usePost<T = any>(path: string, body: any, delay = 220, enabled = true): Async<T> {
  const [s, setS] = useState<{ data: T | null; loading: boolean; error: string | null }>({ data: null, loading: true, error: null });
  const [n, setN] = useState(0);
  const key = JSON.stringify(body);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      ctl.current?.abort(); const c = new AbortController(); ctl.current = c;
      setS(p => ({ ...p, loading: true }));
      post<T>(path, JSON.parse(key), c.signal).then(d => setS({ data: d, loading: false, error: null }))
        .catch(e => { if (e.name !== "AbortError") setS(p => ({ data: p.data, loading: false, error: String(e.message || e) })); });
    }, delay);
    return () => clearTimeout(t);
  }, [path, key, n, enabled]);
  return { ...s, reload: () => setN(x => x + 1) };
}

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(es => { const r = es[0].contentRect; setSize({ w: Math.floor(r.width), h: Math.floor(r.height) }); });
    ro.observe(ref.current); return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

export function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!isFinite(target)) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(target); return; }
    let raf = 0; const t0 = performance.now(); const from = 0;
    const tick = (t: number) => { const p = Math.min(1, (t - t0) / ms); const e = 1 - Math.pow(1 - p, 3); setV(from + (target - from) * e); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
