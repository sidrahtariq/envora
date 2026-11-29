// Canvas-based interactive GIS map: Web-Mercator slippy map, raster overlays from the backend, waterbody vectors,
// markers, drawing tools, hover info, offline-safe graticule. Basemap tiles are optional (OpenStreetMap-derived).
import React, { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import { get, API } from "../services/api";
import { Icon } from "../components/ui";

const TS = 256;
const mx = (lon: number) => (lon + 180) / 360;
const my = (lat: number) => { const s = Math.sin((lat * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const ilon = (x: number) => x * 360 - 180;
const ilat = (y: number) => { const n = Math.PI - 2 * Math.PI * y; return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };

export const BASEMAPS: Record<string, { name: string; url: string; attr: string }> = {
  dark: { name: "Dark (CARTO / OSM)", url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png", attr: "© OpenStreetMap contributors © CARTO" },
  streets: { name: "Streets (OpenStreetMap)", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attr: "© OpenStreetMap contributors" },
  none: { name: "No basemap (data only)", url: "", attr: "" },
};
export interface Marker { id: string; lon: number; lat: number; label?: string; color?: string; selected?: boolean; kind?: "pin" | "dot" | "zone" }
export interface ImgLayer { id: string; url: string; bounds: [number, number, number, number]; opacity: number; visible: boolean }
export interface MapHandle { fit: (b: number[]) => void; flyTo: (lon: number, lat: number, z: number) => void; project: (lon: number, lat: number) => [number, number]; view: () => any }
interface Props {
  center?: [number, number]; zoom?: number; images?: ImgLayer[]; showWater?: boolean; waterOpacity?: number; basemap?: string; markers?: Marker[];
  polygons?: { id: string; ring: number[][]; color: string; fill?: number; dashed?: boolean; label?: string }[]; tileBox?: boolean; draw?: "none" | "rect" | "polygon";
  onDraw?: (ring: number[][]) => void; onClick?: (lon: number, lat: number) => void; onMarker?: (m: Marker) => void; hoverInfo?: (lon: number, lat: number, wb: any | null) => React.ReactNode;
  children?: React.ReactNode; controls?: boolean; minZoom?: number; maxZoom?: number; onView?: (v: any) => void; cursorProbe?: boolean;
}

const MapView = forwardRef<MapHandle, Props>(function MapView(p, apiRef) {
  const { images = [], showWater = true, waterOpacity = 0.55, basemap = "dark", markers = [], polygons = [], tileBox = true, draw = "none", controls = true } = p;
  const wrap = useRef<HTMLDivElement>(null); const cv = useRef<HTMLCanvasElement>(null);
  const view = useRef({ lon: p.center?.[0] ?? 78.48, lat: p.center?.[1] ?? 17.5, z: p.zoom ?? 8.6 });
  const [, force] = useState(0); const redraw = useRef(false);
  const tiles = useRef(new Map<string, HTMLImageElement | "fail">()); const imgs = useRef(new Map<string, HTMLImageElement>());
  const water = useRef<{ bbox: number[]; zoom: number; feats: any[]; paths?: Map<number, Path2D> } | null>(null);
  const [tileFail, setTileFail] = useState(false); const [wbInfo, setWbInfo] = useState<string>("");
  const [hover, setHover] = useState<{ x: number; y: number; lon: number; lat: number; wb: any } | null>(null);
  const drawPts = useRef<number[][]>([]); const drag = useRef<any>(null); const size = useRef({ w: 600, h: 400, dpr: 1 });
  const propsRef = useRef(p); propsRef.current = p;
  const mm = (v = view.current) => { const s = TS * Math.pow(2, v.z); return { s, cx: mx(v.lon) * s, cy: my(v.lat) * s }; };
  const toScreen = (lon: number, lat: number): [number, number] => { const { s, cx, cy } = mm(); return [mx(lon) * s - cx + size.current.w / 2, my(lat) * s - cy + size.current.h / 2]; };
  const toLL = (x: number, y: number): [number, number] => { const { s, cx, cy } = mm(); return [ilon((x - size.current.w / 2 + cx) / s), ilat((y - size.current.h / 2 + cy) / s)]; };
  const bounds = () => { const [w, n] = toLL(0, 0), [e, s] = toLL(size.current.w, size.current.h); return [w, s, e, n]; };
  const req = () => { if (!redraw.current) { redraw.current = true; requestAnimationFrame(() => { redraw.current = false; paint(); }); } };

  useImperativeHandle(apiRef, () => ({
    fit: (b) => { const { w, h } = size.current; const zx = Math.log2(w * 0.9 / TS / (mx(b[2]) - mx(b[0]))), zy = Math.log2(h * 0.9 / TS / Math.abs(my(b[1]) - my(b[3]))); animateTo((b[0] + b[2]) / 2, ilat((my(b[1]) + my(b[3])) / 2), Math.min(zx, zy)); },
    flyTo: (lon, lat, z) => animateTo(lon, lat, z), project: toScreen, view: () => view.current,
  }));
  function animateTo(lon: number, lat: number, z: number) {
    const a = { ...view.current }; const t0 = performance.now(); const dur = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 650; z = Math.max(propsRef.current.minZoom ?? 4, Math.min(propsRef.current.maxZoom ?? 18, z));
    const step = (t: number) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); view.current = { lon: a.lon + (lon - a.lon) * e, lat: a.lat + (lat - a.lat) * e, z: a.z + (z - a.z) * e }; req(); afterMove(); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  // ---------------- data loading ----------------
  const wbTimer = useRef<any>(null);
  const loadWater = useCallback(() => {
    clearTimeout(wbTimer.current);
    wbTimer.current = setTimeout(async () => {
      if (!propsRef.current.showWater) return; const z = Math.max(5, Math.min(15, Math.round(view.current.z))); const b = bounds();
      const cur = water.current; if (cur && cur.zoom === z && b[0] >= cur.bbox[0] && b[1] >= cur.bbox[1] && b[2] <= cur.bbox[2] && b[3] <= cur.bbox[3]) return;
      const dw = (b[2] - b[0]) * 0.4, dh = (b[3] - b[1]) * 0.4; const bb = [b[0] - dw, b[1] - dh, b[2] + dw, b[3] + dh];
      try { const r = await get(`/api/waterbodies?bbox=${bb.map(v => v.toFixed(4)).join(",")}&zoom=${z}`); water.current = { bbox: bb, zoom: z, feats: r.features }; setWbInfo(`${r.returned.toLocaleString()} of ${r.matched.toLocaleString()} waterbodies in view${r.min_area_ha ? ` (≥ ${r.min_area_ha} ha at this zoom)` : ""}`); req(); } catch { /* offline */ }
    }, 180);
  }, []);
  const afterMove = () => { loadWater(); propsRef.current.onView?.({ ...view.current, bounds: bounds() }); };

  function tile(z: number, x: number, y: number, bm: string): HTMLImageElement | null {
    const cfg = BASEMAPS[bm]; if (!cfg?.url) return null; const n = 1 << z; const xx = ((x % n) + n) % n; const key = `${bm}/${z}/${xx}/${y}`; const c = tiles.current.get(key);
    if (c === "fail") return null; if (c) return c.complete && c.naturalWidth ? c : null;
    const im = new Image(); im.crossOrigin = "anonymous"; im.onload = () => req(); im.onerror = () => { tiles.current.set(key, "fail"); if ([...tiles.current.values()].filter(v => v === "fail").length > 6 && ![...tiles.current.values()].some(v => v !== "fail" && (v as HTMLImageElement).complete && (v as HTMLImageElement).naturalWidth)) setTileFail(true); };
    im.src = cfg.url.replace("{s}", "abcd"[(xx + y) % 4]).replace("{z}", String(z)).replace("{x}", String(xx)).replace("{y}", String(y)); tiles.current.set(key, im); return null;
  }
  const getImg = (url: string) => { let im = imgs.current.get(url); if (!im) { im = new Image(); im.onload = () => req(); im.src = url; imgs.current.set(url, im); } return im.complete && im.naturalWidth ? im : null; };

  // ---------------- painting ----------------
  function paint() {
    const c = cv.current; if (!c) return; const ctx = c.getContext("2d")!; const { w, h, dpr } = size.current; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#08192e"); g.addColorStop(1, "#06121f"); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const v = view.current; const b = bounds();
    // graticule (always drawn: keeps the map informative offline)
    const span = b[2] - b[0]; const step = [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5].find(s => span / s < 14) || 5;
    ctx.lineWidth = 1; ctx.font = "10px Inter, sans-serif"; ctx.fillStyle = "rgba(111,135,163,.8)";
    for (let lo = Math.ceil(b[0] / step) * step; lo < b[2]; lo += step) { const [x] = toScreen(lo, 0); ctx.strokeStyle = "rgba(120,170,230,.08)"; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); ctx.fillText(lo.toFixed(step < 0.1 ? 2 : 1) + "°E", x + 3, h - 6); }
    for (let la = Math.ceil(b[1] / step) * step; la < b[3]; la += step) { const [, y] = toScreen(0, la); ctx.strokeStyle = "rgba(120,170,230,.08)"; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); ctx.fillText(la.toFixed(step < 0.1 ? 2 : 1) + "°N", 4, y - 3); }
    // basemap tiles
    const bm = propsRef.current.basemap ?? "dark";
    if (BASEMAPS[bm]?.url) {
      const z = Math.max(0, Math.min(18, Math.round(v.z))); const k = Math.pow(2, v.z - z); const { s, cx, cy } = mm(); const n = 1 << z; const ts = TS * k; const x0 = Math.floor((cx - w / 2) / ts), x1 = Math.floor((cx + w / 2) / ts), y0 = Math.max(0, Math.floor((cy - h / 2) / ts)), y1 = Math.min(n - 1, Math.floor((cy + h / 2) / ts));
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const im = tile(z, x, y, bm); if (im) ctx.drawImage(im, Math.round(x * ts - cx + w / 2), Math.round(y * ts - cy + h / 2), Math.ceil(ts) + 1, Math.ceil(ts) + 1); }
    }
    // raster overlays
    for (const L of propsRef.current.images || []) { if (!L.visible) continue; const im = getImg(L.url); if (!im) continue; const [x0, y0] = toScreen(L.bounds[0], L.bounds[3]), [x1, y1] = toScreen(L.bounds[2], L.bounds[1]); ctx.globalAlpha = L.opacity; ctx.imageSmoothingEnabled = true; ctx.drawImage(im, x0, y0, x1 - x0, y1 - y0); ctx.globalAlpha = 1; }
    // tile footprint
    if (propsRef.current.tileBox ?? true) { const [x0, y0] = toScreen(78, 18), [x1, y1] = toScreen(79, 17); ctx.setLineDash([6, 5]); ctx.strokeStyle = "rgba(41,197,232,.7)"; ctx.lineWidth = 1.4; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]); ctx.fillStyle = "rgba(41,197,232,.9)"; ctx.font = "600 10.5px Inter, sans-serif"; ctx.fillText("SRTM + WorldCover coverage (full-resolution analysis)", x0 + 8, y0 + 15); }
    // waterbodies
    const W = water.current; if (propsRef.current.showWater && W) {
      ctx.fillStyle = `rgba(47,140,255,${propsRef.current.waterOpacity ?? 0.55})`; ctx.strokeStyle = "rgba(140,210,255,.9)"; ctx.lineWidth = 0.8;
      for (const f of W.feats) { ctx.beginPath(); for (const r of f.rings) { for (let i = 0; i < r.length; i += 2) { const [x, y] = toScreen(r[i], r[i + 1]); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.closePath(); } ctx.fill("evenodd"); ctx.stroke(); }
    }
    // polygons
    for (const P of propsRef.current.polygons || []) { ctx.beginPath(); P.ring.forEach(([lo, la], i) => { const [x, y] = toScreen(lo, la); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); ctx.fillStyle = P.color + Math.round((P.fill ?? 0.12) * 255).toString(16).padStart(2, "0"); ctx.fill(); ctx.strokeStyle = P.color; ctx.lineWidth = 2; ctx.setLineDash(P.dashed ? [7, 5] : []); ctx.stroke(); ctx.setLineDash([]);
      if (P.label) { const [x, y] = toScreen(P.ring[0][0], P.ring[0][1]); ctx.fillStyle = P.color; ctx.font = "600 11px Inter, sans-serif"; ctx.fillText(P.label, x + 4, y - 6); } }
    // drawing in progress
    if (drawPts.current.length) { ctx.beginPath(); drawPts.current.forEach(([lo, la], i) => { const [x, y] = toScreen(lo, la); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.strokeStyle = "#f5b942"; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]); drawPts.current.forEach(([lo, la]) => { const [x, y] = toScreen(lo, la); ctx.fillStyle = "#f5b942"; ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill(); }); }
    // markers
    const t = performance.now() / 1000;
    for (const m of propsRef.current.markers || []) { const [x, y] = toScreen(m.lon, m.lat); if (x < -30 || y < -30 || x > w + 30 || y > h + 30) continue; const col = m.color || "#29c5e8";
      if (m.selected) { const k = (t % 1.6) / 1.6; ctx.beginPath(); ctx.arc(x, y, 14 + 22 * k, 0, 7); ctx.strokeStyle = col + Math.round((1 - k) * 160).toString(16).padStart(2, "0"); ctx.lineWidth = 2; ctx.stroke(); }
      ctx.save(); ctx.shadowColor = col; ctx.shadowBlur = m.selected ? 22 : 10; ctx.beginPath(); ctx.arc(x, y, m.kind === "dot" ? 5 : m.selected ? 15 : 12.5, 0, 7); ctx.fillStyle = m.kind === "dot" ? col : "#071426"; ctx.fill(); ctx.restore();
      if (m.kind !== "dot") { ctx.beginPath(); ctx.arc(x, y, m.selected ? 15 : 12.5, 0, 7); ctx.lineWidth = 2.5; ctx.strokeStyle = col; ctx.stroke(); ctx.fillStyle = "#fff"; ctx.font = "700 11.5px Inter, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(m.label || "", x, y + 0.5); ctx.textAlign = "start"; ctx.textBaseline = "alphabetic"; } }
    if (propsRef.current.markers?.some(m => m.selected)) req();
    // scale bar
    const mpp = (156543.03 * Math.cos((v.lat * Math.PI) / 180)) / Math.pow(2, v.z); const targets = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000]; const len = targets.find(m => m / mpp > 70) || 100000; const px = len / mpp;
    ctx.strokeStyle = "#cfe2f5"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w - 20 - px, h - 26); ctx.lineTo(w - 20 - px, h - 20); ctx.lineTo(w - 20, h - 20); ctx.lineTo(w - 20, h - 26); ctx.stroke(); ctx.fillStyle = "#cfe2f5"; ctx.font = "11px Inter, sans-serif"; ctx.textAlign = "right"; ctx.fillText(len >= 1000 ? len / 1000 + " km" : len + " m", w - 20, h - 30); ctx.textAlign = "start";
  }

  // ---------------- interaction ----------------
  const hit = (lon: number, lat: number) => { const W = water.current; if (!W) return null; let best: any = null; for (const f of W.feats) { let inside = false; for (const r of f.rings) { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1]; if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c; } if (c) inside = !inside; } if (inside && (!best || f.area_ha < best.area_ha)) best = f; } return best; };
  useEffect(() => {
    const el = wrap.current!; const c = cv.current!;
    const resize = () => { const r = el.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1); size.current = { w: r.width, h: r.height, dpr }; c.width = r.width * dpr; c.height = r.height * dpr; req(); loadWater(); };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();
    const pts = new Map<number, [number, number]>(); let pinch = 0;
    const pos = (e: PointerEvent): [number, number] => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const down = (e: PointerEvent) => { if ((e.target as HTMLElement).closest(".map-panel,.map-ctl,.twin-bar")) return; el.setPointerCapture(e.pointerId); const [x, y] = pos(e); pts.set(e.pointerId, [x, y]);
      const mode = propsRef.current.draw || "none";
      if (mode === "rect") { const ll = toLL(x, y); drawPts.current = [ll]; drag.current = { rect: true, a: ll }; }
      else if (mode === "polygon") { drag.current = { click: [x, y], moved: false, poly: true }; }
      else drag.current = { x, y, lon: view.current.lon, lat: view.current.lat, moved: false }; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } };
    const move = (e: PointerEvent) => { const [x, y] = pos(e); const [lo, la] = toLL(x, y);
      if (pts.has(e.pointerId)) pts.set(e.pointerId, [x, y]);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { view.current.z = Math.max(propsRef.current.minZoom ?? 4, Math.min(propsRef.current.maxZoom ?? 18, view.current.z + Math.log2(d / pinch))); } pinch = d; req(); return; }
      const D = drag.current;
      if (D?.rect) { const a = D.a; drawPts.current = [a, [lo, a[1]], [lo, la], [a[0], la], a]; req(); return; }
      if (D && !D.rect && !D.poly && e.buttons) { const dx = x - D.x, dy = y - D.y; if (Math.abs(dx) + Math.abs(dy) > 3) D.moved = true; const { s } = mm(); const nx = mx(D.lon) - dx / s, ny = my(D.lat) - dy / s; view.current.lon = ilon(nx); view.current.lat = ilat(Math.max(0.001, Math.min(0.999, ny))); req(); afterMove(); setHover(null); return; }
      if (D?.poly) { if (Math.hypot(x - D.click[0], y - D.click[1]) > 4) D.moved = true; }
      if (propsRef.current.hoverInfo) { const wb = propsRef.current.showWater ? hit(lo, la) : null; setHover({ x, y, lon: lo, lat: la, wb }); } };
    const up = (e: PointerEvent) => { const D = drag.current; pts.delete(e.pointerId); pinch = 0; drag.current = null; const [x, y] = pos(e);
      if (D?.rect) { const r = drawPts.current; drawPts.current = []; req(); if (r.length === 5 && Math.abs(r[0][0] - r[2][0]) > 1e-4) propsRef.current.onDraw?.(r.slice(0, 4)); return; }
      if (D?.poly && !D.moved) { drawPts.current.push(toLL(x, y)); req(); return; }
      if (D && !D.moved && !D.poly) { const [lo, la] = toLL(x, y); const mk = (propsRef.current.markers || []).find(m => { const [mxp, myp] = toScreen(m.lon, m.lat); return Math.hypot(mxp - x, myp - y) < 16; }); if (mk) propsRef.current.onMarker?.(mk); else propsRef.current.onClick?.(lo, la); } };
    const dbl = (e: MouseEvent) => { if (propsRef.current.draw === "polygon" && drawPts.current.length >= 3) { const r = drawPts.current.slice(0, -1); drawPts.current = []; req(); propsRef.current.onDraw?.(r.length >= 3 ? r : []); return; } const r = el.getBoundingClientRect(); const [lo, la] = toLL(e.clientX - r.left, e.clientY - r.top); animateTo(lo, la, view.current.z + 1); };
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; const [lo, la] = toLL(x, y); const nz = Math.max(propsRef.current.minZoom ?? 4, Math.min(propsRef.current.maxZoom ?? 18, view.current.z - e.deltaY * 0.0022)); view.current.z = nz; const { s } = mm(); const [x2, y2] = toScreen(lo, la); const nx = mx(view.current.lon) + (x2 - x) / s, ny = my(view.current.lat) + (y2 - y) / s; view.current.lon = ilon(nx); view.current.lat = ilat(ny); req(); afterMove(); };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("dblclick", dbl); el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("pointerleave", () => setHover(null));
    return () => { ro.disconnect(); el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); el.removeEventListener("dblclick", dbl); el.removeEventListener("wheel", wheel); };
  }, []);
  useEffect(() => { req(); loadWater(); }, [images, markers, polygons, basemap, showWater, waterOpacity, draw, tileBox]);
  useEffect(() => { if (draw !== "polygon") drawPts.current = []; req(); }, [draw]);
  useEffect(() => { setTileFail(false); }, [basemap]);
  useEffect(() => { const k = () => req(); k(); }, []);
  const z = (d: number) => animateTo(view.current.lon, view.current.lat, view.current.z + d);

  return <div className="mapwrap" ref={wrap} style={{ cursor: draw !== "none" ? "crosshair" : "grab" }} role="application" aria-label="Interactive map">
    <canvas ref={cv} />
    {controls && <div className="map-ctl"><button aria-label="Zoom in" onClick={() => z(1)}>+</button><button aria-label="Zoom out" onClick={() => z(-1)}>−</button>
      <button aria-label="Reset view" onClick={() => animateTo(78.5, 17.5, p.zoom ?? 8.6)}><Icon n="target" s={15} /></button></div>}
    {p.children}
    <div className="map-status chip" style={{ display: wbInfo && showWater ? "inline-flex" : "none" }}><Icon n="water" s={12} c="#5fd6f0" />{wbInfo}</div>
    {BASEMAPS[basemap]?.url ? <div className="map-attr">{tileFail ? "Basemap tiles unreachable (offline) — data layers only · " : ""}{BASEMAPS[basemap].attr}</div> : <div className="map-attr">Data layers only · © ENVORA analysis</div>}
    {hover && p.hoverInfo && <div className="map-tip" style={{ left: hover.x, top: hover.y }}>{p.hoverInfo(hover.lon, hover.lat, hover.wb)}</div>}
  </div>;
});
export default MapView;
export const fitBox = (b: number[]) => b;
