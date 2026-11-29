// ENVORA chart system: custom SVG charts on d3 scales/shapes (no default chart-library styling).
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { sankey as d3sankey, sankeyLinkHorizontal } from "d3-sankey";
import { useSize } from "../hooks/useApi";
import { Icon, Tag } from "../components/ui";

export const PALETTE = ["#29c5e8", "#287bff", "#18b99a", "#f5b942", "#8b7cf6", "#f06565", "#20c997", "#ff8fb1"];
const AX = "rgba(120,170,230,.2)";

/* ---------------- export helpers ---------------- */
function svgToString(svg: SVGSVGElement) {
  const c = svg.cloneNode(true) as SVGSVGElement; c.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = "text{fill:#a9bcd2;font:11px Inter,Segoe UI,sans-serif}.grid line{stroke:rgba(120,170,230,.12)}";
  c.insertBefore(style, c.firstChild);
  const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect"); bg.setAttribute("width", "100%"); bg.setAttribute("height", "100%"); bg.setAttribute("fill", "#0b1d33"); c.insertBefore(bg, c.firstChild);
  return new XMLSerializer().serializeToString(c);
}
function download(url: string, name: string) { const a = document.createElement("a"); a.href = url; a.download = name; a.click(); }
export function exportChart(root: HTMLElement | null, kind: "svg" | "png", name: string) {
  const svg = root?.querySelector("svg") as SVGSVGElement | null; if (!svg) return;
  const s = svgToString(svg);
  if (kind === "svg") { download(URL.createObjectURL(new Blob([s], { type: "image/svg+xml" })), name + ".svg"); return; }
  const r = svg.getBoundingClientRect(); const img = new Image();
  img.onload = () => { const cv = document.createElement("canvas"); cv.width = r.width * 2; cv.height = r.height * 2; const x = cv.getContext("2d")!; x.scale(2, 2); x.drawImage(img, 0, 0, r.width, r.height); download(cv.toDataURL("image/png"), name + ".png"); };
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(s);
}
export function ChartCard({ title, sub, tag, children, h = 280, tools, name, className = "", legend }: any) {
  const ref = useRef<HTMLDivElement>(null); const [m, setM] = useState(false);
  return <section className={`card ${className}`}>
    <div className="card-h"><div><h3>{title}</h3>{sub && <div className="sub">{sub}</div>}</div>
      <div className="tools">{(Array.isArray(tag) ? tag : tag ? [tag] : []).map((t: string) => <Tag key={t} t={t} />)}{tools}
        <span className="exp"><button className="iconbtn" style={{ width: 28, height: 28, borderRadius: 8 }} aria-label="Export chart" onClick={() => setM(!m)}><Icon n="download" s={14} /></button>
          {m && <div className="exp-menu"><button onClick={() => { exportChart(ref.current, "png", name || title); setM(false); }}>Export PNG</button><button onClick={() => { exportChart(ref.current, "svg", name || title); setM(false); }}>Export SVG</button></div>}</span></div></div>
    {legend}<div ref={ref} style={{ height: h === "auto" ? undefined : h, position: "relative" }}>{children}</div></section>;
}
export function Legend({ items, off, toggle }: { items: { id: string; name: string; color: string }[]; off?: Set<string>; toggle?: (id: string) => void }) {
  return <div className="legend" style={{ marginBottom: 6 }}>{items.map(i => <span key={i.id} className={off?.has(i.id) ? "off" : ""} onClick={() => toggle?.(i.id)}><i style={{ background: i.color }} />{i.name}</span>)}</div>;
}
function Tip({ x, y, w, title, rows }: any) {
  const flip = x > w * 0.62;
  return <div className="tip" style={{ left: x, top: y, transform: `translate(${flip ? "calc(-100% - 12px)" : "12px"}, -50%)` }}>
    <div className="t">{title}</div>{rows.map((r: any, i: number) => <div className="r" key={i}><span><i style={{ background: r.color }} />{r.name}</span><b>{r.value}</b></div>)}</div>;
}
const useReveal = () => { const [k, setK] = useState(0); useEffect(() => setK(1), []); return k; };

/* ---------------- Line / forecast chart ---------------- */
export interface LineSeries { id: string; name: string; color?: string; data: { x: any; y: number | null; lo?: number; hi?: number }[]; area?: boolean; dashed?: boolean; band?: boolean; width?: number; axis?: "l" | "r"; points?: boolean; step?: boolean }
export function LineChart({ series, xType = "time", yFmt = (v: number) => String(v), xFmt, yLabel, yRightLabel, height = 280, zoomable = true, markers = [], yDomain, legend = true, refLines = [] }:
  { series: LineSeries[]; xType?: "time" | "linear" | "band"; yFmt?: (v: number) => string; xFmt?: (v: any) => string; yLabel?: string; yRightLabel?: string; height?: number; zoomable?: boolean; markers?: { x: any; label: string; color?: string }[]; yDomain?: [number, number]; legend?: boolean; refLines?: { y: number; label: string; color?: string }[] }) {
  const [ref, { w }] = useSize<HTMLDivElement>(); const gid = useId().replace(/:/g, "");
  const [off, setOff] = useState<Set<string>>(new Set()); const [hover, setHover] = useState<number | null>(null);
  const [dom, setDom] = useState<[any, any] | null>(null); const [sel, setSel] = useState<[number, number] | null>(null);
  const rk = useReveal();
  const m = { t: 12, r: series.some(s => s.axis === "r") ? 52 : 16, b: 26, l: 48 }; const H = height - (legend ? 26 : 0); const iw = Math.max(10, w - m.l - m.r), ih = H - m.t - m.b;
  const vis = series.filter(s => !off.has(s.id));
  const xs = useMemo(() => series.flatMap(s => s.data.map(d => +d.x)), [series]);
  const full: [number, number] = [d3.min(xs) ?? 0, d3.max(xs) ?? 1];
  const d: [number, number] = dom ? [+dom[0], +dom[1]] : full;
  const x = (xType === "time" ? d3.scaleTime() : d3.scaleLinear()).domain(d as any).range([0, iw]);
  const inDom = (v: any) => +v >= d[0] && +v <= d[1];
  const ext = (axis: string) => { const vals = vis.filter(s => (s.axis || "l") === axis).flatMap(s => s.data.filter(p => inDom(p.x)).flatMap(p => [p.y, p.lo, p.hi]).filter(v => v != null) as number[]); return vals.length ? [d3.min(vals)!, d3.max(vals)!] : [0, 1]; };
  const le = ext("l"), re = ext("r"); const pad = (e: number[]) => { const p = (e[1] - e[0]) * 0.08 || 1; return [e[0] - p, e[1] + p]; };
  const yl = d3.scaleLinear().domain(yDomain || pad(le)).nice().range([ih, 0]); const yr = d3.scaleLinear().domain(pad(re)).nice().range([ih, 0]);
  const Y = (s: LineSeries) => (s.axis === "r" ? yr : yl);
  const curve = (s: LineSeries) => s.step ? d3.curveStepAfter : d3.curveMonotoneX;
  const xticks = x.ticks(Math.max(2, Math.floor(iw / 90)));
  const fx = xFmt || ((v: any) => (xType === "time" ? d3.timeFormat(d[1] - d[0] > 4 * 365 * 864e5 ? "%Y" : "%b %Y")(new Date(v)) : String(v)));
  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect(); const px = e.clientX - r.left; const xv = +x.invert(px);
    const base = vis[0]?.data || []; if (!base.length) return; let bi = 0, bd = Infinity; base.forEach((p, i) => { const dd = Math.abs(+p.x - xv); if (dd < bd) { bd = dd; bi = i; } }); setHover(+base[bi].x);
    if (sel) setSel([sel[0], px]);
  }
  function down(e: React.PointerEvent<SVGRectElement>) { if (!zoomable) return; const r = (e.currentTarget as SVGRectElement).getBoundingClientRect(); setSel([e.clientX - r.left, e.clientX - r.left]); (e.target as any).setPointerCapture?.(e.pointerId); }
  function up() { if (sel && Math.abs(sel[1] - sel[0]) > 12) { const a = Math.min(sel[0], sel[1]), b = Math.max(sel[0], sel[1]); setDom([x.invert(a), x.invert(b)]); } setSel(null); }
  const hv = hover != null ? vis.map(s => ({ s, p: s.data.find(p => +p.x === hover) })).filter(o => o.p && o.p.y != null) : [];
  const hx = hover != null ? x(hover as any) : 0;
  return <div className="chart" ref={ref} style={{ height }}>
    {legend && series.length > 1 && <Legend items={series.map(s => ({ id: s.id, name: s.name, color: s.color || PALETTE[0] }))} off={off} toggle={id => setOff(o => { const n = new Set(o); n.has(id) ? n.delete(id) : n.add(id); return n; })} />}
    {dom && <button className="btn sm" style={{ position: "absolute", right: 6, top: 0, zIndex: 3 }} onClick={() => setDom(null)}><Icon n="reset" s={12} />Reset zoom</button>}
    {w > 0 && <svg width={w} height={H}>
      <defs>{series.map((s, i) => { const c = s.color || PALETTE[i % 8]; return <React.Fragment key={s.id}>
        <linearGradient id={`${gid}a${i}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".42" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient>
        <linearGradient id={`${gid}b${i}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".28" /><stop offset="1" stopColor={c} stopOpacity=".1" /></linearGradient></React.Fragment>; })}
        <clipPath id={`${gid}c`}><rect x="0" y="-4" width={iw} height={ih + 8} /></clipPath></defs>
      <g transform={`translate(${m.l},${m.t})`}>
        <g className="grid">{yl.ticks(5).map(t => <g key={t} transform={`translate(0,${yl(t)})`}><line x2={iw} /><text x={-8} dy=".32em" textAnchor="end">{yFmt(t)}</text></g>)}</g>
        {series.some(s => s.axis === "r") && yr.ticks(5).map(t => <text key={t} x={iw + 8} y={yr(t)} dy=".32em">{t}</text>)}
        {xticks.map(t => <text key={+t} x={x(t as any)} y={ih + 18} textAnchor="middle">{fx(t)}</text>)}
        {yLabel && <text transform={`translate(${-38},${ih / 2}) rotate(-90)`} textAnchor="middle">{yLabel}</text>}
        {yRightLabel && <text transform={`translate(${iw + 44},${ih / 2}) rotate(90)`} textAnchor="middle">{yRightLabel}</text>}
        <g clipPath={`url(#${gid}c)`}>
          {refLines.map((r, i) => <g key={i}><line x1={0} x2={iw} y1={yl(r.y)} y2={yl(r.y)} stroke={r.color || "#f5b942"} strokeDasharray="5 4" opacity=".7" /><text x={iw - 4} y={yl(r.y) - 4} textAnchor="end" style={{ fill: r.color || "#f5b942" }}>{r.label}</text></g>)}
          {markers.map((mk, i) => <g key={i}><line x1={x(mk.x)} x2={x(mk.x)} y1={0} y2={ih} stroke={mk.color || "#a9bcd2"} strokeDasharray="3 4" opacity=".6" /><text x={x(mk.x) + 4} y={10} style={{ fill: mk.color || "#a9bcd2" }}>{mk.label}</text></g>)}
          {vis.map((s, i) => { const idx = series.indexOf(s); const c = s.color || PALETTE[idx % 8]; const Ys = Y(s); const data = s.data.filter(p => p.y != null);
            const line = d3.line<any>().defined(p => p.y != null).x(p => x(p.x)).y(p => Ys(p.y)).curve(curve(s));
            const area = d3.area<any>().x(p => x(p.x)).y0(ih).y1(p => Ys(p.y)).curve(curve(s));
            const band = d3.area<any>().x(p => x(p.x)).y0(p => Ys(p.lo)).y1(p => Ys(p.hi)).curve(curve(s));
            const path = line(data) || ""; return <g key={s.id}>
              {s.band && <path d={band(data.filter(p => p.lo != null)) || ""} fill={`url(#${gid}b${idx})`} className="fade-up" />}
              {s.area && <path d={area(data) || ""} fill={`url(#${gid}a${idx})`} className="fade-up" />}
              <path d={path} fill="none" stroke={c} strokeWidth={s.width || 2.2} strokeDasharray={s.dashed ? "6 5" : undefined} strokeLinecap="round" style={{ filter: `drop-shadow(0 0 5px ${c}66)` }} />
              {s.points && data.map((p, j) => <circle key={j} cx={x(p.x)} cy={Ys(p.y)} r={3.5} fill="#071426" stroke={c} strokeWidth={2} />)}</g>; })}
        </g>
        {hover != null && <g pointerEvents="none"><line x1={hx} x2={hx} y1={0} y2={ih} stroke="#a9bcd2" strokeDasharray="3 3" opacity=".5" />{hv.map(o => <circle key={o.s.id} cx={hx} cy={Y(o.s)(o.p!.y as number)} r={4.5} fill={o.s.color || PALETTE[series.indexOf(o.s) % 8]} stroke="#071426" strokeWidth={2} />)}</g>}
        {sel && <rect x={Math.min(sel[0], sel[1])} y={0} width={Math.abs(sel[1] - sel[0])} height={ih} fill="rgba(41,197,232,.12)" stroke="#29c5e8" />}
        <rect width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => { setHover(null); }} onPointerDown={down} onPointerUp={up} onDoubleClick={() => setDom(null)} style={{ cursor: zoomable ? "crosshair" : "default", touchAction: "pan-y" }} />
      </g></svg>}
    {hover != null && hv.length > 0 && <Tip x={m.l + hx} y={m.t + 30} w={w} title={fx(hover)} rows={hv.flatMap(o => { const c = o.s.color || PALETTE[series.indexOf(o.s) % 8]; const r = [{ color: c, name: o.s.name, value: yFmt(o.p!.y as number) }]; if (o.s.band && o.p!.lo != null) r.push({ color: c + "88", name: "95% interval", value: `${yFmt(o.p!.lo!)} – ${yFmt(o.p!.hi!)}` }); return r; })} />}
  </div>;
}

/* ---------------- Bars ---------------- */
export interface BarRow { label: string; values: Record<string, number>; note?: string }
export function BarChart({ rows, keys, colors, horizontal = false, height = 260, fmt = (v: number) => String(v), stacked = false, diverging = false, yLabel, domain, labelWidth = 130, showValues = true, onSelect, selected }:
  { rows: BarRow[]; keys: { id: string; name: string; color?: string }[]; colors?: string[]; horizontal?: boolean; height?: number; fmt?: (v: number) => string; stacked?: boolean; diverging?: boolean; yLabel?: string; domain?: [number, number]; labelWidth?: number; showValues?: boolean; onSelect?: (r: BarRow) => void; selected?: string }) {
  const [ref, { w }] = useSize<HTMLDivElement>(); const gid = useId().replace(/:/g, ""); const [hv, setHv] = useState<{ i: number; k?: string; x: number; y: number } | null>(null);
  const m = horizontal ? { t: 6, r: showValues ? 64 : 14, b: 22, l: labelWidth } : { t: 14, r: 10, b: 34, l: 46 };
  const iw = Math.max(10, w - m.l - m.r), ih = height - m.t - m.b;
  const cols = keys.map((k, i) => k.color || colors?.[i] || PALETTE[i % 8]);
  const tot = (r: BarRow) => keys.reduce((a, k) => a + (r.values[k.id] || 0), 0);
  const vmax = domain ? domain[1] : d3.max(rows, r => stacked ? tot(r) : d3.max(keys, k => r.values[k.id] || 0)) || 1;
  const vmin = domain ? domain[0] : diverging ? Math.min(0, d3.min(rows, r => d3.min(keys, k => r.values[k.id] || 0)) || 0) : 0;
  const band = d3.scaleBand().domain(rows.map(r => r.label)).range(horizontal ? [0, ih] : [0, iw]).padding(0.28);
  const val = d3.scaleLinear().domain([vmin, vmax]).nice().range(horizontal ? [0, iw] : [ih, 0]);
  const sub = d3.scaleBand().domain(keys.map(k => k.id)).range([0, band.bandwidth()]).padding(0.12);
  const ticks = val.ticks(horizontal ? Math.max(2, Math.min(6, Math.floor(iw / 70))) : 5);
  return <div className="chart" ref={ref} style={{ height }}>{w > 0 && <svg width={w} height={height}>
    <defs>{cols.map((c, i) => <linearGradient key={i} id={`${gid}g${i}`} x1={horizontal ? "0" : "0"} y1={horizontal ? "0" : "0"} x2={horizontal ? "1" : "0"} y2={horizontal ? "0" : "1"}><stop offset="0" stopColor={c} stopOpacity={horizontal ? .55 : 1} /><stop offset="1" stopColor={c} stopOpacity={horizontal ? 1 : .45} /></linearGradient>)}</defs>
    <g transform={`translate(${m.l},${m.t})`}>
      <g className="grid">{ticks.map(t => <g key={t} transform={horizontal ? `translate(${val(t)},0)` : `translate(0,${val(t)})`}>{horizontal ? <><line y2={ih} /><text y={ih + 15} textAnchor="middle">{fmt(t)}</text></> : <><line x2={iw} /><text x={-8} dy=".32em" textAnchor="end">{fmt(t)}</text></>}</g>)}</g>
      {diverging && <line {...(horizontal ? { x1: val(0), x2: val(0), y1: 0, y2: ih } : { y1: val(0), y2: val(0), x1: 0, x2: iw })} stroke="#a9bcd2" opacity=".5" />}
      {yLabel && !horizontal && <text transform={`translate(${-36},${ih / 2}) rotate(-90)`} textAnchor="middle">{yLabel}</text>}
      {rows.map((r, ri) => { let acc = 0; const sel = selected === r.label;
        return <g key={r.label} transform={horizontal ? `translate(0,${band(r.label)})` : `translate(${band(r.label)},0)`} onClick={() => onSelect?.(r)} style={{ cursor: onSelect ? "pointer" : "default" }}>
          {horizontal ? <text x={-10} y={band.bandwidth() / 2} dy=".32em" textAnchor="end" style={{ fill: sel ? "#fff" : "#a9bcd2" }}>{r.label.length > 24 ? r.label.slice(0, 23) + "…" : r.label}</text> : <text x={band.bandwidth() / 2} y={ih + 16} textAnchor="middle">{r.label.length > 12 ? r.label.slice(0, 11) + "…" : r.label}</text>}
          {keys.map((k, ki) => { const v = r.values[k.id] || 0; let a: number, b: number;
            if (stacked) { a = val(acc); b = val(acc + v); acc += v; } else { a = val(Math.min(0, v)); b = val(Math.max(0, v)); if (!diverging) { a = val(0); b = val(v); } }
            const th = Math.abs(b - a); const pos = horizontal ? Math.min(a, b) : Math.min(a, b); const bw = stacked ? band.bandwidth() : sub.bandwidth(); const off = stacked ? 0 : sub(k.id)!;
            const c = diverging ? (v >= 0 ? "#20c997" : "#f06565") : cols[ki]; const gi = diverging ? (v >= 0 ? cols.findIndex(x => x === "#20c997") : -1) : ki;
            return <g key={k.id} onMouseMove={e => { const rr = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(); setHv({ i: ri, k: k.id, x: e.clientX - rr.left, y: e.clientY - rr.top }); }} onMouseLeave={() => setHv(null)}>
              <rect className={horizontal ? "bar-growx" : "bar-grow"} style={{ animationDelay: `${ri * 40}ms`, transformOrigin: horizontal ? `${diverging ? val(0) : 0}px 0` : `0 ${diverging ? val(0) : ih}px` }} rx={Math.min(7, th / 2, bw / 2)}
                x={horizontal ? pos : off} y={horizontal ? off : pos} width={horizontal ? th : bw} height={horizontal ? bw : th}
                fill={diverging ? c : `url(#${gid}g${ki})`} opacity={hv && (hv.i !== ri || hv.k !== k.id) ? .55 : 1} stroke={sel ? "#fff" : "none"} />
              {showValues && th > 0 && (!stacked || th > 22) && <text className="fade-up" x={horizontal ? (v >= 0 ? pos + th + 6 : pos - 6) : off + bw / 2} y={horizontal ? off + bw / 2 : (v >= 0 ? pos - 5 : pos + th + 12)} dy={horizontal ? ".32em" : 0} textAnchor={horizontal ? (v >= 0 ? "start" : "end") : "middle"} style={{ fill: "#e6eefb", fontSize: 11 }}>{fmt(v)}</text>}</g>; })}</g>; })}
    </g></svg>}
    {hv && <Tip x={hv.x} y={hv.y} w={w} title={rows[hv.i].label} rows={keys.map((k, ki) => ({ color: cols[ki], name: k.name, value: fmt(rows[hv.i].values[k.id] || 0) })).concat(rows[hv.i].note ? [{ color: "transparent", name: rows[hv.i].note!, value: "" }] : [])} />}
  </div>;
}

/* ---------------- Donut (multi-layer) ---------------- */
export interface DonutItem { label: string; value: number; color: string }
export function Donut({ rings, center, height = 250, fmt = (v: number) => v.toFixed(1), unit = "" }: { rings: { name: string; items: DonutItem[] }[]; center?: { top: string; bottom?: string }; height?: number; fmt?: (v: number) => string; unit?: string }) {
  const [ref, { w }] = useSize<HTMLDivElement>(); const [hv, setHv] = useState<string | null>(null); const [off, setOff] = useState<Set<string>>(new Set());
  const size = Math.min(height, w * 0.62 || height); const R = size / 2 - 4; const n = rings.length; const th = Math.min(30, (R * 0.55) / n);
  const labels = Array.from(new Map(rings.flatMap(r => r.items).map(i => [i.label, i.color])).entries());
  return <div className="chart" ref={ref} style={{ height, display: "flex", alignItems: "center", gap: 14 }}>
    <svg width={size} height={size} style={{ flex: "none" }}><g transform={`translate(${size / 2},${size / 2})`}>
      {rings.map((ring, ri) => { const outer = R - ri * (th + 4), inner = outer - th; const items = ring.items.filter(i => !off.has(i.label)); const pie = d3.pie<DonutItem>().value(d => d.value).sort(null).padAngle(0.012)(items);
        return pie.map((a, i) => { const arc = d3.arc<any>().innerRadius(inner).outerRadius(outer + (hv === a.data.label ? 5 : 0)).cornerRadius(5);
          return <path key={ring.name + a.data.label} className="donut-seg" d={arc(a) || ""} fill={a.data.color} opacity={hv && hv !== a.data.label ? 0.35 : 1} onMouseEnter={() => setHv(a.data.label)} onMouseLeave={() => setHv(null)}><title>{`${ring.name} · ${a.data.label}: ${fmt(a.data.value)}${unit}`}</title></path>; }); })}
      {center && <g textAnchor="middle" pointerEvents="none"><text y={-2} style={{ fill: "#f5f8ff", fontSize: size > 200 ? 24 : 18, fontWeight: 700 }}>{hv ? fmt(rings[0].items.find(i => i.label === hv)?.value ?? 0) + unit : center.top}</text><text y={18} style={{ fontSize: 11 }}>{hv || center.bottom}</text></g>}
    </g></svg>
    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4, maxHeight: height, overflow: "auto" }}>
      {labels.map(([l, c]) => { const v0 = rings[0].items.find(i => i.label === l)?.value; const tot = rings[0].items.reduce((a, b) => a + b.value, 0);
        return <div key={l} onMouseEnter={() => setHv(l)} onMouseLeave={() => setHv(null)} onClick={() => setOff(o => { const s = new Set(o); s.has(l) ? s.delete(l) : s.add(l); return s; })} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, cursor: "pointer", opacity: off.has(l) ? .35 : 1 }}>
          <i style={{ width: 10, height: 10, borderRadius: 3, background: c, flex: "none" }} /><span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: hv === l ? "#fff" : "#a9bcd2" }}>{l}</span>
          {v0 != null && <b>{(v0 / tot * 100).toFixed(1)}%</b>}</div>; })}
      {rings.length > 1 && <div className="xs muted" style={{ marginTop: 4 }}>{rings.map((r, i) => `${i === 0 ? "Outer" : "Inner"}: ${r.name}`).join(" · ")}</div>}
    </div></div>;
}

/* ---------------- Radar ---------------- */
export function Radar({ axes, series, height = 300, max = 100, fmt = (v: number) => v.toFixed(0) }: { axes: string[]; series: { name: string; color: string; values: number[]; fill?: boolean; dashed?: boolean }[]; height?: number; max?: number; fmt?: (v: number) => string }) {
  const [ref, { w }] = useSize<HTMLDivElement>(); const [hv, setHv] = useState<{ s: number; i: number } | null>(null); const gid = useId().replace(/:/g, "");
  const size = Math.min(height, w); const R = size / 2 - 52; const cx = w / 2, cy = height / 2; const n = axes.length;
  const ang = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n; const pt = (i: number, v: number) => [cx + Math.cos(ang(i)) * R * (v / max), cy + Math.sin(ang(i)) * R * (v / max)];
  return <div className="chart" ref={ref} style={{ height }}>{w > 0 && <svg width={w} height={height}>
    <defs>{series.map((s, i) => <radialGradient key={i} id={`${gid}r${i}`}><stop offset="0" stopColor={s.color} stopOpacity=".05" /><stop offset="1" stopColor={s.color} stopOpacity=".38" /></radialGradient>)}</defs>
    {[0.25, 0.5, 0.75, 1].map(f => <polygon key={f} points={axes.map((_, i) => pt(i, max * f).join(",")).join(" ")} fill="none" stroke={AX} />)}
    {axes.map((a, i) => { const [x, y] = pt(i, max * 1.12); return <g key={a}><line x1={cx} y1={cy} x2={pt(i, max)[0]} y2={pt(i, max)[1]} stroke={AX} /><text x={x} y={y} textAnchor={Math.abs(x - cx) < 8 ? "middle" : x > cx ? "start" : "end"} dy=".32em" style={{ fill: "#c8d7ea", fontSize: 11.5 }}>{a}</text></g>; })}
    {series.map((s, si) => <g key={s.name}><polygon className="fade-up" points={s.values.map((v, i) => pt(i, v).join(",")).join(" ")} fill={s.fill === false ? "none" : `url(#${gid}r${si})`} stroke={s.color} strokeWidth={2.2} strokeDasharray={s.dashed ? "5 4" : undefined} style={{ filter: `drop-shadow(0 0 6px ${s.color}66)` }} />
      {s.values.map((v, i) => { const [x, y] = pt(i, v); return <circle key={i} cx={x} cy={y} r={hv?.s === si && hv.i === i ? 6 : 3.5} fill={s.color} stroke="#071426" strokeWidth={2} onMouseEnter={() => setHv({ s: si, i })} onMouseLeave={() => setHv(null)} />; })}</g>)}
    {hv && (() => { const [x, y] = pt(hv.i, series[hv.s].values[hv.i]); return <g pointerEvents="none"><rect x={x + 10} y={y - 24} rx={8} width={Math.max(86, axes[hv.i].length * 6 + 30)} height={34} fill="#0a1b30" stroke={series[hv.s].color} /><text x={x + 18} y={y - 11} style={{ fill: "#fff", fontSize: 11 }}>{axes[hv.i]}</text><text x={x + 18} y={y + 3} style={{ fill: series[hv.s].color, fontWeight: 700 }}>{series[hv.s].name}: {fmt(series[hv.s].values[hv.i])}</text></g>; })()}
  </svg>}</div>;
}

/* ---------------- Heatmap / risk matrix ---------------- */
export function Heatmap({ rows, cols, values, height, fmt = (v: number) => v.toFixed(0), scale = "risk", cellH = 36, labelW = 190, onCell }: { rows: string[]; cols: string[]; values: number[][]; height?: number; fmt?: (v: number) => string; scale?: "risk" | "good" | "blue"; cellH?: number; labelW?: number; onCell?: (r: number, c: number) => void }) {
  const [ref, { w }] = useSize<HTMLDivElement>(); const [hv, setHv] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  const col = (v: number) => scale === "risk" ? d3.interpolateRgbBasis(["#14735f", "#20c997", "#f5b942", "#f08a5d", "#e5484d"])(Math.min(1, Math.max(0, v / 100))) : scale === "good" ? d3.interpolateRgbBasis(["#e5484d", "#f5b942", "#20c997", "#29c5e8"])(Math.min(1, Math.max(0, v / 100))) : d3.interpolateRgbBasis(["#0c2a4d", "#287bff", "#29c5e8", "#e6fbff"])(Math.min(1, Math.max(0, v / 100)));
  const cw = Math.max(30, (w - labelW) / cols.length); const H = height || rows.length * cellH + 32;
  return <div className="chart" ref={ref} style={{ height: H }}>{w > 0 && <svg width={w} height={H}>
    {cols.map((c, j) => <text key={c} x={labelW + j * cw + cw / 2} y={14} textAnchor="middle">{c}</text>)}
    {rows.map((r, i) => <g key={r} transform={`translate(0,${24 + i * cellH})`}><text x={labelW - 10} y={cellH / 2} dy=".32em" textAnchor="end" style={{ fill: "#c8d7ea" }}>{r.length > 30 ? r.slice(0, 29) + "…" : r}</text>
      {cols.map((c, j) => <g key={c} onMouseMove={e => { const rr = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(); setHv({ r: i, c: j, x: e.clientX - rr.left, y: e.clientY - rr.top }); }} onMouseLeave={() => setHv(null)} onClick={() => onCell?.(i, j)} style={{ cursor: onCell ? "pointer" : "default" }}>
        <rect className="fade-up" x={labelW + j * cw + 2} y={2} width={cw - 4} height={cellH - 4} rx={8} fill={col(values[i][j])} opacity={hv && hv.r === i && hv.c === j ? 1 : .88} style={{ animationDelay: `${(i + j) * 30}ms` }} />
        <text x={labelW + j * cw + cw / 2} y={cellH / 2} dy=".32em" textAnchor="middle" style={{ fill: "#04101f", fontWeight: 700 }}>{fmt(values[i][j])}</text></g>)}</g>)}</svg>}
    {hv && <Tip x={hv.x} y={hv.y} w={w} title={rows[hv.r]} rows={[{ color: col(values[hv.r][hv.c]), name: cols[hv.c], value: fmt(values[hv.r][hv.c]) }]} />}</div>;
}

/* ---------------- Treemap ---------------- */
export function Treemap({ data, height = 240, fmt = (v: number) => v.toFixed(0) }: { data: { name: string; value: number; color: string }[]; height?: number; fmt?: (v: number) => string }) {
  const [ref, { w }] = useSize<HTMLDivElement>(); const [hv, setHv] = useState<string | null>(null);
  const root = useMemo(() => d3.treemap<any>().size([Math.max(w, 10), height]).paddingInner(3).round(true)(d3.hierarchy<any>({ children: data.filter(d => d.value > 0) }).sum(d => d.value).sort((a, b) => b.value! - a.value!)), [data, w, height]);
  return <div className="chart" ref={ref} style={{ height }}>{w > 0 && <svg width={w} height={height}>{root.leaves().map((l: any) => {
    const bw = l.x1 - l.x0, bh = l.y1 - l.y0; return <g key={l.data.name} transform={`translate(${l.x0},${l.y0})`} onMouseEnter={() => setHv(l.data.name)} onMouseLeave={() => setHv(null)}>
      <rect className="fade-up" width={bw} height={bh} rx={9} fill={l.data.color} opacity={hv && hv !== l.data.name ? .5 : .92} />
      {bw > 70 && bh > 38 && <><text x={9} y={19} style={{ fill: "#04101f", fontWeight: 700, fontSize: 12 }}>{l.data.name}</text><text x={9} y={35} style={{ fill: "#04101f", fontSize: 11 }}>{fmt(l.data.value)}</text></>}<title>{`${l.data.name}: ${fmt(l.data.value)}`}</title></g>; })}</svg>}</div>;
}

/* ---------------- Sankey ---------------- */
export function Sankey({ nodes, links, height = 260, fmt = (v: number) => v.toFixed(0), colors }: { nodes: { id: string; name: string; color?: string }[]; links: { source: string; target: string; value: number }[]; height?: number; fmt?: (v: number) => string; colors?: string[] }) {
  const [ref, { w }] = useSize<HTMLDivElement>(); const [hv, setHv] = useState<number | null>(null); const gid = useId().replace(/:/g, "");
  const g = useMemo(() => { if (w < 50) return null; const s = d3sankey<any, any>().nodeId((d: any) => d.id).nodeWidth(14).nodePadding(18).extent([[4, 6], [w - 4, height - 6]]);
    return s({ nodes: nodes.map(n => ({ ...n })), links: links.filter(l => l.value > 0).map(l => ({ ...l })) }); }, [nodes, links, w, height]);
  return <div className="chart" ref={ref} style={{ height }}>{g && <svg width={w} height={height}>
    <defs>{g.links.map((l: any, i: number) => <linearGradient key={i} id={`${gid}${i}`} gradientUnits="userSpaceOnUse" x1={l.source.x1} x2={l.target.x0}><stop offset="0" stopColor={l.source.color || PALETTE[0]} stopOpacity=".55" /><stop offset="1" stopColor={l.target.color || PALETTE[1]} stopOpacity=".55" /></linearGradient>)}</defs>
    {g.links.map((l: any, i: number) => <path key={i} className="fade-up" d={sankeyLinkHorizontal()(l) || ""} fill="none" stroke={`url(#${gid}${i})`} strokeWidth={Math.max(2, l.width)} opacity={hv == null || hv === i ? 1 : .3} onMouseEnter={() => setHv(i)} onMouseLeave={() => setHv(null)}><title>{`${l.source.name} → ${l.target.name}: ${fmt(l.value)}`}</title></path>)}
    {g.nodes.map((n: any) => <g key={n.id}><rect x={n.x0} y={n.y0} width={n.x1 - n.x0} height={Math.max(2, n.y1 - n.y0)} rx={4} fill={n.color || PALETTE[0]} />
      <text x={n.x0 < w / 2 ? n.x1 + 7 : n.x0 - 7} y={(n.y0 + n.y1) / 2} dy=".32em" textAnchor={n.x0 < w / 2 ? "start" : "end"} style={{ fill: "#dce8f7" }}>{n.name} · {fmt(n.value)}</text></g>)}</svg>}</div>;
}

/* ---------------- Waterfall ---------------- */
export function Waterfall({ steps, height = 240, fmt = (v: number) => v.toFixed(0), unit }: { steps: { label: string; value: number; total?: boolean; color?: string }[]; height?: number; fmt?: (v: number) => string; unit?: string }) {
  const [ref, { w }] = useSize<HTMLDivElement>(); const m = { t: 18, r: 8, b: 34, l: 52 }; const iw = Math.max(10, w - m.l - m.r), ih = height - m.t - m.b;
  let run = 0; const bars = steps.map(s => { const a = s.total ? 0 : run; const b = s.total ? s.value : run + s.value; run = s.total ? s.value : b; return { ...s, a, b }; });
  const y = d3.scaleLinear().domain([0, d3.max(bars, b => Math.max(b.a, b.b)) || 1]).nice().range([ih, 0]); const x = d3.scaleBand().domain(bars.map(b => b.label)).range([0, iw]).padding(0.3);
  return <div className="chart" ref={ref} style={{ height }}>{w > 0 && <svg width={w} height={height}><g transform={`translate(${m.l},${m.t})`}>
    <g className="grid">{y.ticks(4).map(t => <g key={t} transform={`translate(0,${y(t)})`}><line x2={iw} /><text x={-8} dy=".32em" textAnchor="end">{fmt(t)}</text></g>)}</g>
    {bars.map((b, i) => <g key={b.label}><rect className="bar-grow" style={{ animationDelay: `${i * 80}ms`, transformOrigin: `0 ${y(Math.min(b.a, b.b))}px` }} x={x(b.label)} y={y(Math.max(b.a, b.b))} width={x.bandwidth()} height={Math.max(2, Math.abs(y(b.a) - y(b.b)))} rx={6} fill={b.color || (b.total ? "#287bff" : "#29c5e8")} opacity=".92" />
      <text x={x(b.label)! + x.bandwidth() / 2} y={y(Math.max(b.a, b.b)) - 6} textAnchor="middle" style={{ fill: "#e6eefb" }}>{fmt(b.value)}</text><text x={x(b.label)! + x.bandwidth() / 2} y={ih + 16} textAnchor="middle">{b.label}</text>
      {i < bars.length - 1 && <line x1={x(b.label)! + x.bandwidth()} x2={x(bars[i + 1].label)!} y1={y(b.b)} y2={y(b.b)} stroke="#6f87a3" strokeDasharray="2 3" />}</g>)}
    {unit && <text transform={`translate(${-40},${ih / 2}) rotate(-90)`} textAnchor="middle">{unit}</text>}</g></svg>}</div>;
}

/* ---------------- Scatter / bubble ---------------- */
export function Scatter({ points, xLabel, yLabel, height = 260, xFmt = (v: number) => v.toFixed(0), yFmt = (v: number) => v.toFixed(0), onSelect }: { points: { id: string; x: number; y: number; r?: number; color?: string; label?: string }[]; xLabel: string; yLabel: string; height?: number; xFmt?: any; yFmt?: any; onSelect?: (id: string) => void }) {
  const [ref, { w }] = useSize<HTMLDivElement>(); const [hv, setHv] = useState<number | null>(null); const m = { t: 10, r: 14, b: 38, l: 50 }; const iw = Math.max(10, w - m.l - m.r), ih = height - m.t - m.b;
  const x = d3.scaleLinear().domain(d3.extent(points, p => p.x) as any).nice().range([0, iw]); const y = d3.scaleLinear().domain(d3.extent(points, p => p.y) as any).nice().range([ih, 0]);
  const rs = d3.scaleSqrt().domain(d3.extent(points, p => p.r ?? 1) as any).range([5, 16]);
  return <div className="chart" ref={ref} style={{ height }}>{w > 0 && <svg width={w} height={height}><g transform={`translate(${m.l},${m.t})`}>
    <g className="grid">{y.ticks(5).map(t => <g key={t} transform={`translate(0,${y(t)})`}><line x2={iw} /><text x={-8} dy=".32em" textAnchor="end">{yFmt(t)}</text></g>)}{x.ticks(6).map(t => <text key={t} x={x(t)} y={ih + 16} textAnchor="middle">{xFmt(t)}</text>)}</g>
    <text x={iw / 2} y={ih + 32} textAnchor="middle">{xLabel}</text><text transform={`translate(${-38},${ih / 2}) rotate(-90)`} textAnchor="middle">{yLabel}</text>
    {points.map((p, i) => <g key={p.id} onMouseEnter={() => setHv(i)} onMouseLeave={() => setHv(null)} onClick={() => onSelect?.(p.id)} style={{ cursor: onSelect ? "pointer" : "default" }}>
      <circle className="fade-up" cx={x(p.x)} cy={y(p.y)} r={rs(p.r ?? 1) * (hv === i ? 1.25 : 1)} fill={p.color || "#29c5e8"} fillOpacity=".55" stroke={p.color || "#29c5e8"} strokeWidth={2} />{p.label && <text x={x(p.x)} y={y(p.y)} dy=".32em" textAnchor="middle" style={{ fill: "#fff", fontWeight: 700, fontSize: 10.5 }}>{p.label}</text>}</g>)}
  </g></svg>}{hv != null && <Tip x={m.l + x(points[hv].x)} y={m.t + y(points[hv].y)} w={w} title={points[hv].id} rows={[{ color: points[hv].color || "#29c5e8", name: xLabel, value: xFmt(points[hv].x) }, { color: points[hv].color || "#29c5e8", name: yLabel, value: yFmt(points[hv].y) }]} />}</div>;
}

/* ---------------- Gauge ---------------- */
export function Gauge({ value, label, size = 170, color, max = 100, sub }: { value: number; label?: string; size?: number; color?: string; max?: number; sub?: string }) {
  const R = size / 2 - 12; const a = d3.scaleLinear().domain([0, max]).range([-Math.PI * 0.75, Math.PI * 0.75]); const arc = d3.arc<any>().innerRadius(R - 14).outerRadius(R).cornerRadius(7);
  const c = color || (value >= 65 ? "#20c997" : value >= 45 ? "#f5b942" : "#f06565"); const id = useId().replace(/:/g, "");
  return <svg width={size} height={size * 0.78} viewBox={`0 0 ${size} ${size * 0.78}`} style={{ display: "block", margin: "0 auto" }}><defs><linearGradient id={id}><stop offset="0" stopColor={c} stopOpacity=".6" /><stop offset="1" stopColor={c} /></linearGradient></defs>
    <g transform={`translate(${size / 2},${size / 2 + 4})`}><path d={arc({ startAngle: a(0), endAngle: a(max) }) || ""} fill="rgba(120,170,230,.16)" /><path className="fade-up" d={arc({ startAngle: a(0), endAngle: a(Math.min(max, value)) }) || ""} fill={`url(#${id})`} style={{ filter: `drop-shadow(0 0 8px ${c}88)` }} />
      <text textAnchor="middle" y={4} style={{ fill: "#fff", fontSize: size / 4.2, fontWeight: 750 }}>{value.toFixed(0)}</text><text textAnchor="middle" y={size / 8 + 6} style={{ fontSize: 11 }}>{label}</text>{sub && <text textAnchor="middle" y={size / 8 + 20} style={{ fontSize: 10 }}>{sub}</text>}</g></svg>;
}
export function Spark({ data, color = "#29c5e8", w = 90, h = 28 }: { data: number[]; color?: string; w?: number; h?: number }) {
  const x = d3.scaleLinear().domain([0, data.length - 1]).range([0, w]); const y = d3.scaleLinear().domain(d3.extent(data) as any).range([h - 2, 2]);
  return <svg width={w} height={h}><path d={d3.line<number>().x((_, i) => x(i)).y(d => y(d)).curve(d3.curveMonotoneX)(data) || ""} fill="none" stroke={color} strokeWidth={2} /></svg>;
}
