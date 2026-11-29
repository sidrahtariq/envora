import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useGet, usePost } from "../hooks/useApi";
import { useApp } from "../hooks/store";
import { api, texUrl } from "../services/api";
import { Card, Seg, Slider, Switch, Skeleton, ErrorBox, PageHead, Tag, Disclaimer, Icon } from "../components/ui";
import { ChartCard, BarChart } from "../charts";
import { nf } from "../services/format";
import TwinView, { View } from "../digital-twin/TwinView";
import type { Scene } from "../digital-twin/renderer";

const DEFAULT_CENTER = { lon: 78.38, lat: 17.45 };
const LAYERS = [["landcover", "Land cover"], ["hillshade", "Hillshade"], ["water", "Waterbodies"], ["suitability", "Suitability"], ["osm", "OSM basemap"]];
function b64ToI16(b: string) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Int16Array(u.buffer); }
function circle(lon: number, lat: number, rM: number, n = 72) { const out: number[][] = []; for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI; out.push([lon + rM * Math.cos(a) / (111320 * Math.cos(lat * Math.PI / 180)), lat + rM * Math.sin(a) / 110574]); } return out; }
function square(lon: number, lat: number, ha: number) { const half = Math.sqrt(ha * 1e4) / 2; const dx = half / (111320 * Math.cos(lat * Math.PI / 180)), dy = half / 110574; return [[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy]]; }
async function osmCanvas(bbox: number[]): Promise<HTMLCanvasElement> {
  const [w, s, e, n] = bbox; const z = 13; const tx = (lo: number) => (lo + 180) / 360 * 2 ** z; const ty = (la: number) => (1 - Math.log(Math.tan(la * Math.PI / 180) + 1 / Math.cos(la * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
  const x0 = Math.floor(tx(w)), x1 = Math.floor(tx(e)), y0 = Math.floor(ty(n)), y1 = Math.floor(ty(s)); const cv = document.createElement("canvas"); const T = 256; cv.width = (x1 - x0 + 1) * T; cv.height = (y1 - y0 + 1) * T; const g = cv.getContext("2d")!;
  const jobs: Promise<void>[] = []; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(new Promise<void>((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => { g.drawImage(i, (x - x0) * T, (y - y0) * T); res(); }; i.onerror = () => rej(new Error("OSM tile unavailable")); i.src = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`; }));
  await Promise.all(jobs);
  const out = document.createElement("canvas"); out.width = out.height = 1024; const og = out.getContext("2d")!; const sx = (tx(w) - x0) * T, sy = (ty(n) - y0) * T, sw = (tx(e) - tx(w)) * T, sh = (ty(s) - ty(n)) * T; og.drawImage(cv, sx, sy, sw, sh, 0, 0, 1024, 1024); return out;
}

export default function Twin() {
  const { inputs, landHa, setLandHa, site, setSite } = useApp();
  const [span, setSpan] = useState(10); const [center, setCenter] = useState<{ lon: number; lat: number }>(site || DEFAULT_CENTER);
  const [mode, setMode] = useState<"split" | "3d" | "2d">("split"); const [layer, setLayer] = useState("landcover"); const [exag, setExag] = useState(1.8); const [shade, setShade] = useState(0.7); const [hyps, setHyps] = useState(false);
  const [showFp, setShowFp] = useState(true); const [showRing, setShowRing] = useState(true); const [bh, setBh] = useState(25); const [fly, setFly] = useState(false); const [hover, setHover] = useState<any>(null); const [pickMode, setPickMode] = useState(false); const [osm, setOsm] = useState<HTMLCanvasElement | null>(null); const [osmMsg, setOsmMsg] = useState<string | null>(null);
  const bbox = useMemo(() => { const dy = span / 2 / 110.574, dx = span / 2 / (111.32 * Math.cos(center.lat * Math.PI / 180)); return [+(center.lon - dx).toFixed(5), +(center.lat - dy).toFixed(5), +(center.lon + dx).toFixed(5), +(center.lat + dy).toFixed(5)]; }, [span, center]);
  const bb = bbox.join(",");
  const sc = useGet<any>(`/api/twin/scene?bbox=${bb}&n=193`);
  const scene: Scene | null = useMemo(() => { const d = sc.data; if (!d) return null; const i16 = b64ToI16(d.heights_b64); return { n: d.n, h: Float32Array.from(i16 as any), wM: d.width_m, hM: d.height_m, min: d.min, max: d.max, bbox: d.bbox }; }, [sc.data]);
  const poly = useMemo(() => square(center.lon, center.lat, landHa), [center, landHa]);
  const view = useRef<View>({ cam: { yaw: 0.6, pitch: 0.7, dist: 12000, tx: 0, tz: 0 }, exag, shade, hyps, tick: 0 });
  const subs = useRef(new Set<() => void>()); const subscribe = useCallback((f: () => void) => { subs.current.add(f); return () => { subs.current.delete(f); }; }, []); const notify = useCallback(() => subs.current.forEach(f => f()), []);
  useEffect(() => { view.current.exag = exag; view.current.shade = shade; view.current.hyps = hyps; notify(); }, [exag, shade, hyps]);
  useEffect(() => { if (!scene) return; const ext = Math.max(scene.wM, scene.hM); const c = view.current.cam; if (mode === "2d") { c.pitch = 1.5; c.dist = ext * 0.95; } else if (c.dist > ext * 3 || c.dist < ext * 0.04 || c.dist === 12000) { c.dist = ext * 1.7; c.tx = 0; c.tz = 0; } notify(); }, [scene, mode]);
  // flythrough
  useEffect(() => { if (!fly) return; let raf = 0, t0 = performance.now(); const y0 = view.current.cam.yaw; const loop = (t: number) => { const k = (t - t0) / 1000; const c = view.current.cam; c.yaw = y0 + k * 0.28; c.pitch = 0.55 + 0.25 * Math.sin(k * 0.5); notify(); raf = requestAnimationFrame(loop); }; if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setFly(false); return; } raf = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf); }, [fly]);
  useEffect(() => { if (layer !== "osm") return; let dead = false; setOsmMsg("Loading OpenStreetMap tiles…"); osmCanvas(bbox).then(c => { if (!dead) { setOsm(c); setOsmMsg(null); } }).catch(() => { if (!dead) { setOsm(null); setOsmMsg("OpenStreetMap tiles could not be reached (offline or blocked) — showing land cover instead."); setLayer("landcover"); } }); return () => { dead = true; }; }, [layer, bb]);
  const base = layer === "osm" ? "landcover" : layer;
  const before = texUrl(base, bbox, 1024); const after = texUrl("landcover_after", bbox, 1024, poly); const shadeU = texUrl("hillshade", bbox, 1024);
  const prisms = useMemo(() => showFp ? [{ poly, bldH: bh, color: [0.96, 0.73, 0.26, 0.85] as any }] : [], [poly, bh, showFp]);
  const ring = useMemo(() => showRing ? circle(center.lon, center.lat, 1000 + Math.sqrt(landHa * 1e4 / Math.PI)) : null, [center, landHa, showRing]);
  const ch = usePost<any>("/api/twin/footprint", useMemo(() => ({ polygon: poly, inputs }), [poly, inputs]), 300);
  const onClickPick = useCallback((hit: any) => { if (pickMode && hit) { setCenter({ lon: +hit.lon.toFixed(5), lat: +hit.lat.toFixed(5) }); setSite({ lon: hit.lon, lat: hit.lat }); } }, [pickMode]);
  const d = ch.data; const comp = d?.change?.composition || {};
  const rows = Object.entries(comp).map(([k, v]: any) => ({ label: k, values: { ha: v.hectares } })).sort((a, b) => b.values.ha - a.values.ha);
  const v2d = mode === "2d";
  const pane = (afterPane: boolean) => <TwinView key={afterPane ? "a" : "b"} scene={scene} texUrl={afterPane ? after : (layer === "osm" && osm ? null : before)} imgOverride={!afterPane && layer === "osm" ? osm : null} shadeUrl={shadeU} view={view} subscribe={subscribe} notify={notify} prisms={afterPane ? prisms : []} ring={afterPane ? ring : null} mode2d={v2d}
    onPick={setHover} onClickPick={onClickPick} label={afterPane ? "After · illustrative footprint scenario" : "Before · current land cover"} tint={afterPane ? "#f5b942" : "#29c5e8"} onFail={m => setOsmMsg(m)} />;
  return <div className="page">
    <PageHead title="Environmental Digital Twin" sub="A terrain-based environmental digital twin built from SRTM elevation, ESA WorldCover and mapped waterbodies — compare the land before and after an illustrative footprint.">
      <Tag t="Observed Data" /><Tag t="Illustrative Scenario" /></PageHead>
    <Disclaimer info>This is a <b>terrain-based environmental digital twin, not a live sensor-connected twin</b>. The amber footprint and 1 km ring are a <b>user-created illustrative scenario</b>, not existing infrastructure. Vertical exaggeration applies to terrain and the prism alike.</Disclaimer>
    <ErrorBox e={sc.error || ch.error} />
    {osmMsg && <div className="disclaimer info"><Icon n="info" s={16} /><div>{osmMsg}</div></div>}
    <div className="grid" style={{ gridTemplateColumns: "minmax(280px,320px) minmax(0,1fr)" }}>
      <div className="col">
        <Card title="View" tag="Derived Analysis"><div className="col">
          <Seg value={mode} onChange={setMode} options={[{ v: "split", l: "Split" }, { v: "3d", l: "3D" }, { v: "2d", l: "2D top-down" }]} />
          <div className="field"><label>Surface layer</label><select className="inp" value={layer} onChange={e => setLayer(e.target.value)} aria-label="Surface layer">{LAYERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <Slider label="Vertical exaggeration" unit="×" value={exag} min={1} max={6} step={0.1} onChange={setExag} />
          <Slider label="Hillshade strength" unit="" value={shade} min={0} max={1} step={0.05} onChange={setShade} />
          <Switch on={hyps} onChange={setHyps} label="Elevation tint" />
          <Seg value={span} onChange={setSpan} options={[{ v: 5, l: "5 km" }, { v: 10, l: "10 km" }, { v: 20, l: "20 km" }]} />
          <div className="row"><button className={`btn sm ${fly ? "primary" : ""}`} onClick={() => setFly(!fly)}><Icon n="play" s={13} />{fly ? "Stop flythrough" : "Flythrough"}</button><button className="btn sm" onClick={() => { const c = view.current.cam; c.yaw = 0.6; c.pitch = 0.7; c.dist = Math.max(scene?.wM || 10000, scene?.hM || 10000) * 1.15; c.tx = 0; c.tz = 0; notify(); }}><Icon n="reset" s={13} />Reset camera</button></div>
          <div className="xs muted">Drag to rotate · Shift/right-drag to pan · scroll to zoom · arrow keys to orbit.</div></div></Card>
        <Card title="Illustrative footprint" sub="Scenario overlay" tag="Illustrative Scenario"><div className="col">
          <Slider label="Land requirement" unit="ha" value={landHa} min={1} max={100} step={0.5} onChange={setLandHa} />
          <Slider label="Prism height" unit="m" value={bh} min={5} max={60} onChange={setBh} />
          <Switch on={showFp} onChange={setShowFp} label="Show footprint" /><Switch on={showRing} onChange={setShowRing} label="Show 1 km environmental ring" />
          <button className={`btn sm ${pickMode ? "primary" : ""}`} onClick={() => setPickMode(!pickMode)}><Icon n="pin" s={13} />{pickMode ? "Click the terrain to place…" : "Place footprint on terrain"}</button>
          <div className="xs muted">Centre {center.lat.toFixed(4)}°N, {center.lon.toFixed(4)}°E{site ? " (from your selected site)" : " (default: Hyderabad)"}</div></div></Card>
        <Card title="Terrain readout" tag="Observed Data">{hover ? <div className="col" style={{ gap: 4 }}><div className="mono">Elevation <b>{hover.h.toFixed(0)} m</b></div><div className="xs muted">{hover.lat.toFixed(4)}°N, {hover.lon.toFixed(4)}°E</div></div> : <div className="xs muted">Hover over the terrain to read SRTM elevation.</div>}
          {scene && <div className="xs muted" style={{ marginTop: 6 }}>Window range {scene.min.toFixed(0)}–{scene.max.toFixed(0)} m · {(scene.wM / 1000).toFixed(1)} × {(scene.hM / 1000).toFixed(1)} km</div>}</Card>
      </div>
      <div className="col">
        <div className={`twin-stage ${mode === "split" ? "" : "single"}`}>{!scene ? <Skeleton h={520} /> : <>{mode !== "3d" && mode !== "2d" ? <>{pane(false)}{pane(true)}</> : pane(true)}</>}</div>
        <div className="grid g2">
          <Card title="Footprint land-cover change" sub={d ? `${nf(d.change.footprint_ha)} ha covered · WorldCover 2021 (10 m)` : ""} tag="Derived Analysis">{!d ? <Skeleton h={180} /> : <BarChart horizontal height={Math.max(150, rows.length * 38 + 20)} labelWidth={140} fmt={v => v.toFixed(1) + " ha"} rows={rows} keys={[{ id: "ha", name: "Hectares", color: "#f5b942" }]} />}<div className="xs muted" style={{ marginTop: 6 }}>Existing land cover that the footprint would replace (before → built).</div></Card>
          <Card title="Scenario impact" sub="From the What-If model for the current inputs" tag="Model Estimate">{!d ? <Skeleton h={180} /> : <div className="grid g2"><div><div className="muted xs">IT load</div><b className="mono">{d.scenario.it_load_mw} MW</b></div><div><div className="muted xs">Electricity</div><b className="mono">{nf(d.scenario.electricity_mwh)} MWh/yr</b></div><div><div className="muted xs">Water</div><b className="mono">{nf(d.scenario.water_m3)} m³/yr</b></div><div><div className="muted xs">Carbon</div><b className="mono">{nf(d.scenario.carbon_t)} tCO₂/yr</b></div></div>}<div className="xs muted" style={{ marginTop: 8 }}>Preliminary screening only — not an environmental approval.</div></Card>
        </div>
      </div></div></div>;
}
