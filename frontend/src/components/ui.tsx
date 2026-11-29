import React, { useEffect, useRef, useState } from "react";
import { useCountUp } from "../hooks/useApi";
import { nf } from "../services/format";

/* ---------- icons ---------- */
const P: Record<string, string> = {
  overview: "M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z",
  site: "M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z",
  whatif: "M4 4h2v16H4zm14 6h2v10h-2zM11 4h2v16h-2zM3 20h18v2H3z",
  xai: "M12 3a9 9 0 1 0 9 9h-2a7 7 0 1 1-7-7zm0 4v5l4 2-.9 1.7L10 13V7zM17 3l.9 2.1L20 6l-2.1.9L17 9l-.9-2.1L14 6l2.1-.9z",
  twin: "M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5",
  risk: "M3 17l6-6 4 4 8-9v5h2V3h-8v2h5l-6.5 7.4-4-4L1.6 15.4z",
  capacity: "M12 3a9 9 0 0 0-9 9h2a7 7 0 0 1 14 0h2a9 9 0 0 0-9-9zm1 9.3V8h-2v5.4l3.3 3.3 1.4-1.4z",
  cool: "M11 2v7.6L5.4 6.4l-1 1.7L10 11.3 4.4 14.4l1 1.7 5.6-3.1V20h2v-7.6l5.6 3.2 1-1.7L14 11.3l5.6-3.2-1-1.7L13 9.6V2z",
  bell: "M12 22a2.3 2.3 0 0 0 2.3-2.3h-4.6A2.3 2.3 0 0 0 12 22zm7-6.3V11a7 7 0 0 0-5.5-6.8V3.5a1.5 1.5 0 0 0-3 0v.7A7 7 0 0 0 5 11v4.7L3 17.7V19h18v-1.3z",
  db: "M12 3C7 3 3 4.3 3 6v12c0 1.7 4 3 9 3s9-1.3 9-3V6c0-1.7-4-3-9-3zm0 2c4 0 7 .9 7 1s-3 1-7 1-7-.9-7-1 3-1 7-1zm0 14c-4 0-7-.9-7-1v-2.2c1.7.8 4.2 1.2 7 1.2s5.3-.4 7-1.2V18c0 .1-3 1-7 1zm0-5c-4 0-7-.9-7-1V9.8C6.7 10.6 9.2 11 12 11s5.3-.4 7-1.2V13c0 .1-3 1-7 1z",
  water: "M12 2.5S5 10 5 15a7 7 0 0 0 14 0c0-5-7-12.5-7-12.5z", bolt: "M13 2 4 14h6l-1 8 9-12h-6z", leaf: "M20 4C9 4 4 9 4 15c0 1.6.5 3 1.2 4L3 21.5 4.5 23l2.4-2.3C8 21.5 9.5 22 11 22c6 0 9-5 9-18zM8 17c2-4 6-7 10-8-3 2-5.500 5-6.500 9z",
  co2: "M7 8a5 5 0 0 1 9.6-1.8A4 4 0 0 1 17 14H7a3.500 3.500 0 0 1 0-7z", sun: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11 1h2v3h-2zm0 19h2v3h-2zM1 11h3v2H1zm19 0h3v2h-3zM4.2 5.600 5.600 4.200l2.100 2.100-1.400 1.400zm12.100 12.100 1.400-1.400 2.100 2.100-1.400 1.400zM4.200 18.400l2.100-2.100 1.400 1.400-2.100 2.100zM16.300 6.300l2.100-2.100 1.400 1.400-2.100 2.100z",
  map: "M9 3 3 5.500v15.500l6-2.500 6 2.500 6-2.500V3l-6 2.500zm0 2.200 4 1.700v12.200l-4-1.700z", layers: "M12 2 2 7l10 5 10-5zM4 12.500l8 4 8-4M4 16.500l8 4 8-4",
  check: "M9 16.200 4.800 12l-1.400 1.400L9 19 21 7l-1.400-1.400z", x: "M18.300 5.700 12 12l6.300 6.300-1.400 1.400L10.600 13.400 4.300 19.700 2.900 18.300 9.200 12 2.900 5.700 4.300 4.300l6.300 6.300 6.300-6.300z",
  plus: "M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z", min: "M5 11h14v2H5z", home: "M12 3 2 12h3v8h5v-6h4v6h5v-8h3z", eye: "M12 5C6 5 2 12 2 12s4 7 10 7 10-7 10-7-4-7-10-7zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8z",
  eyeoff: "M2 4.300 3.300 3 21 20.700 19.700 22l-3-3A10 10 0 0 1 12 19C6 19 2 12 2 12a18 18 0 0 1 4.100-4.900zm10-.300c6 0 10 8 10 8a18 18 0 0 1-3.200 4.100L16.900 14A4 4 0 0 0 10 7.100L8.200 5.300A10 10 0 0 1 12 4z",
  menu: "M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z", download: "M12 3v12l4-4 1.400 1.400L12 18l-5.400-5.600L8 11l4 4V3zM4 19h16v2H4z", reset: "M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z",
  info: "M11 7h2v2h-2zm0 4h2v6h-2zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", cube: "M12 2 3 7v10l9 5 9-5V7zm0 2.300L18.500 8 12 11.700 5.500 8zM5 9.700l6 3.400v6.600l-6-3.300zm8 10V13.100l6-3.400v6.700z",
  play: "M8 5v14l11-7z", pause: "M6 5h4v14H6zm8 0h4v14h-4z", tilt: "M3 17l9-11 9 11zM3 20h18v2H3z", pencil: "M3 17.250V21h3.750L17.810 9.940l-3.750-3.750zM20.710 7.040a1 1 0 0 0 0-1.410l-2.340-2.340a1 1 0 0 0-1.410 0l-1.830 1.830 3.750 3.750z",
  target: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.900 3A9 9 0 0 0 13 3.100V1h-2v2.100A9 9 0 0 0 3.100 11H1v2h2.100A9 9 0 0 0 11 20.900V23h2v-2.100A9 9 0 0 0 20.900 13H23v-2z",
};
export function Icon({ n, s = 18, c = "currentColor" }: { n: string; s?: number; c?: string }) {
  return <svg width={s} height={s} viewBox="0 0 24 24" fill={n === "twin" || n === "layers" ? "none" : c} stroke={n === "twin" || n === "layers" ? c : "none"} strokeWidth="1.8" strokeLinejoin="round" aria-hidden><path d={P[n] || P.info} /></svg>;
}

/* ---------- data-category tags (Observed / Derived / Baseline ...) ---------- */
export const TAGS: Record<string, { cls: string; def: string }> = {
  "Observed Data": { cls: "t-observed", def: "Values taken directly from the supplied cleaned datasets, unmodified." },
  "Derived Analysis": { cls: "t-derived", def: "Calculated by ENVORA from the supplied datasets using a documented formula." },
  "Planning Baseline": { cls: "t-baseline", def: "Built-in static planning value (data/reference/*.json). Illustrative and editable - not a measurement." },
  "Reference Benchmark": { cls: "t-benchmark", def: "Engineering comparison range for planning. Not vendor-verified and not measured performance at the site." },
  "Illustrative Scenario": { cls: "t-illustrative", def: "Predefined or user-configured example scenario. Not an observation or a prediction of a specific site." },
  "User Assumption": { cls: "t-user", def: "Value entered by you. Change it to see how results respond." },
  "Model Estimate": { cls: "t-model", def: "Output of a statistical / machine-learning model trained on the supplied data." },
  "Forecast": { cls: "t-forecast", def: "Statistical projection beyond the observed record, with uncertainty." },
  "Regional Coverage Indicator": { cls: "t-regional", def: "Limited geographical coverage: one grid cell or state-level statistic, not a site measurement." },
  "Preliminary Assessment": { cls: "t-prelim", def: "Preliminary site-screening guidance - not statutory site approval." },
};
export function Tag({ t, note }: { t: string; note?: string }) {
  const [o, setO] = useState(false); const d = TAGS[t] || TAGS["Derived Analysis"];
  return <span className={`tag ${d.cls}`} tabIndex={0} onMouseEnter={() => setO(true)} onMouseLeave={() => setO(false)} onFocus={() => setO(true)} onBlur={() => setO(false)} aria-label={`${t}: ${d.def}`}>
    <i />{t}{o && <span className="pop"><b>{t}</b>{d.def}{note ? <><br /><br />{note}</> : null}</span>}</span>;
}

/* ---------- layout bits ---------- */
export function Card({ title, sub, tag, tools, children, className = "", flat = false, style }: any) {
  return <section className={`card ${flat ? "flat" : ""} ${className}`} style={style}>
    {(title || tools) && <div className="card-h" style={flat ? { padding: "14px 16px 0" } : undefined}><div><h3>{title}</h3>{sub && <div className="sub">{sub}</div>}</div>
      <div className="tools">{(Array.isArray(tag) ? tag : tag ? [tag] : []).map((t: string) => <Tag key={t} t={t} />)}{tools}</div></div>}
    {children}</section>;
}
export function Kpi({ icon, label, value, unit, sub, tag, color, decimals = 0, raw }: any) {
  const v = useCountUp(typeof value === "number" ? value : NaN);
  return <div className="card kpi" style={color ? ({ "--kc": color + "44" } as any) : undefined}>
    <div className="k-l"><span className="kico" style={color ? { color, background: color + "1f" } : undefined}><Icon n={icon || "db"} s={16} /></span>{label}</div>
    <div className="k-v">{raw ?? (typeof value === "number" ? nf(v, decimals) : value)}{unit && <small>{unit}</small>}</div>
    <div className="k-s row" style={{ gap: 6 }}>{tag && <Tag t={tag} />}{sub}</div></div>;
}
export function Seg({ value, options, onChange }: { value: any; options: { v: any; l: string }[]; onChange: (v: any) => void }) {
  return <div className="seg" role="tablist">{options.map(o => <button key={String(o.v)} role="tab" aria-selected={o.v === value} className={o.v === value ? "on" : ""} onClick={() => onChange(o.v)}>{o.l}</button>)}</div>;
}
export function Skeleton({ h = 200 }: { h?: number }) { return <div className="skel" style={{ height: h }} aria-busy="true" />; }
export function Pill({ cls, children }: any) { return <span className={`pill ${cls}`}>{children}</span>; }
export function classPill(c: string) { const k = c?.toLowerCase(); return <Pill cls={k === "high" ? "p-high" : k === "moderate" ? "p-mod" : "p-low"}>{c}</Pill>; }
export function ErrorBox({ e }: { e: string | null }) { return e ? <div className="disclaimer" role="alert">⚠ {e}</div> : null; }

export function Slider({ label, unit, value, min, max, step = 1, onChange, tag, fmt, hint }: any) {
  const [txt, setTxt] = useState(String(value));
  useEffect(() => setTxt(String(value)), [value]);
  const bad = !(isFinite(+txt) && +txt >= min && +txt <= max);
  const p = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100;
  return <div className="field"><label><span>{label} {tag && <Tag t={tag} />}</span><span className="u">{unit}</span></label>
    <div className="sliderrow"><input type="range" min={min} max={max} step={step} value={value} style={{ "--p": p + "%" } as any} aria-label={label} onChange={e => onChange(+e.target.value)} />
      <input className={`inp ${bad ? "bad" : ""}`} value={txt} inputMode="decimal" aria-label={label + " value"} onChange={e => { setTxt(e.target.value); const v = +e.target.value; if (isFinite(v) && v >= min && v <= max && e.target.value.trim() !== "") onChange(v); }} /></div>
    {bad ? <div className="err">Enter a value between {min} and {max}</div> : hint ? <div className="xs muted">{hint}</div> : null}</div>;
}
export function Switch({ on, onChange, label }: any) {
  return <label className={`check ${on ? "on" : ""}`}><span className={`sw ${on ? "on" : ""}`} /><input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} style={{ display: "none" }} />{label}</label>;
}
export function Modal({ onClose, children, title }: any) {
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, []);
  return <div className="modal-bg" onClick={onClose}><div className="modal" role="dialog" aria-label={title} onClick={e => e.stopPropagation()}>
    <div className="row" style={{ marginBottom: 12 }}><h3 style={{ fontSize: 18 }}>{title}</h3><button className="iconbtn right" onClick={onClose} aria-label="Close"><Icon n="x" s={16} /></button></div>{children}</div></div>;
}
export function Disclaimer({ children, info }: any) { return <div className={`disclaimer ${info ? "info" : ""}`}><Icon n="info" s={16} /><div>{children}</div></div>; }
export function PageHead({ title, sub, children }: any) { return <div className="page-head"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div><div className="right row">{children}</div></div>; }
export function SourceList({ items }: { items: { label?: string; source: string; factor?: string }[] }) {
  return <div className="list">{items.map((s, i) => <div className="li" key={i}><span className="ic ic-neu"><Icon n="db" s={12} /></span><div><b>{s.factor || ""}</b> {s.source} {s.label && <Tag t={s.label} />}</div></div>)}</div>;
}
export function useToast() {
  const [t, setT] = useState<string | null>(null);
  useEffect(() => { if (!t) return; const id = setTimeout(() => setT(null), 2600); return () => clearTimeout(id); }, [t]);
  return [t ? <div className="toast" role="status">{t}</div> : null, setT] as const;
}
