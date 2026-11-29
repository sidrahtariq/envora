import React, { useEffect, useMemo, useRef, useState } from "react";
import { usePost, useGet } from "../hooks/useApi";
import { post, layerUrl } from "../services/api";
import { useApp, DEFAULT_WEIGHTS } from "../hooks/store";
import { Card, Slider, Seg, Skeleton, ErrorBox, PageHead, Tag, Disclaimer, classPill, Icon, Switch } from "../components/ui";
import { ChartCard, BarChart, Radar, Donut } from "../charts";
import MapView from "../maps/GeoMap";
import { MapLayerPanel, SuitLegend, LcLegend } from "../maps/panels";
import { FACTORS, FACTOR_LABEL, FACTOR_COLOR, nf, scoreColor, clsOf } from "../services/format";

const PRESETS: Record<string, Record<string, number>> = {
  balanced: DEFAULT_WEIGHTS,
  water: { land_cover: .25, terrain: .12, climate: .18, water: .30, electricity: .08, carbon: .07 },
  terrain: { land_cover: .27, terrain: .33, climate: .15, water: .10, electricity: .08, carbon: .07 },
  carbon: { land_cover: .22, terrain: .12, climate: .16, water: .12, electricity: .14, carbon: .24 },
};
const ZC: Record<string, string> = { A: "#29c5e8", B: "#18b99a", C: "#f5b942" };

export default function Site() {
  const { weights, setWeights, inputs, setInputs, landHa, setLandHa, setZone, zone, region, setRegion, setSite, nav } = useApp();
  const body = useMemo(() => ({ weights, it_load_mw: inputs.it_load_mw, pue: inputs.pue, utilisation_pct: inputs.utilisation_pct, wue_l_per_kwh: inputs.wue_l_per_kwh, required_land_ha: landHa, region: region ? { bbox: region.bbox, polygon: region.polygon } : {} }), [weights, inputs, landHa, region]);
  const r = usePost<any>("/api/site/recommend", body, 250); const d = r.data;
  const meta = useGet<any>("/api/meta");
  const [layers, setLayers] = useState<Record<string, boolean>>({ suit: true, landcover: false, elevation: false, risk: false, water: true });
  const [op, setOp] = useState(0.72); const [bm, setBm] = useState("dark"); const [tool, setTool] = useState<"none" | "rect" | "polygon">("none");
  const [pick, setPick] = useState<any>(null); const [sel, setSel] = useState<string>("Z:A"); const [probe, setProbe] = useState<any>(null);
  const wq = "w=" + FACTORS.map(f => weights[f]).join(",") + "&mwh=" + Math.round(d?.requirements.electricity_mwh || 0);
  const images = [
    { id: "elev", url: layerUrl("elevation"), bounds: [78, 17, 79, 18] as any, opacity: .9, visible: layers.elevation },
    { id: "lc", url: layerUrl("landcover"), bounds: [78, 17, 79, 18] as any, opacity: .85, visible: layers.landcover },
    { id: "risk", url: layerUrl("risk"), bounds: [78, 17, 79, 18] as any, opacity: op, visible: layers.risk },
    { id: "suit", url: layerUrl("suitability", wq), bounds: [78, 17, 79, 18] as any, opacity: op, visible: layers.suit },
  ];
  const zones = d ? Object.values(d.zones) as any[] : [];
  const markers = d ? [
    ...d.candidates.map((c: any) => ({ id: "C:" + c.rank, lon: c.lon, lat: c.lat, label: String(c.rank), color: scoreColor(c.score), selected: sel === "C:" + c.rank })),
    ...zones.map((z: any) => ({ id: "Z:" + z.zone, lon: z.lon, lat: z.lat, label: z.zone, color: ZC[z.zone], selected: sel === "Z:" + z.zone })),
  ] : [];
  const cur = useMemo(() => { if (!d) return null; if (sel.startsWith("Z:")) return d.zones[sel.slice(2)]; return d.candidates.find((c: any) => "C:" + c.rank === sel); }, [d, sel]);
  useEffect(() => { if (cur) { setSite({ lon: cur.lon, lat: cur.lat }); if (sel.startsWith("Z:")) setZone(sel.slice(2)); } }, [cur]);
  const polygons = region?.polygon ? [{ id: "region", ring: region.polygon, color: "#f5b942", fill: .08, label: "Selected study region" }] : region?.bbox ? [{ id: "region", ring: [[region.bbox[0], region.bbox[3]], [region.bbox[2], region.bbox[3]], [region.bbox[2], region.bbox[1]], [region.bbox[0], region.bbox[1]]], color: "#f5b942", fill: .06, dashed: true, label: region.name }] : [];
  const evalClick = async (lon: number, lat: number) => { try { setProbe({ loading: true, lon, lat }); const p = await post("/api/site/evaluate", { ...body, lon, lat }); setProbe({ ...p, lon, lat }); } catch (e: any) { setProbe({ error: String(e.message) }); } };
  const setPreset = (k: string) => setWeights(PRESETS[k]);
  const wsum = FACTORS.reduce((a, f) => a + weights[f], 0);
  const sectors = d?.sectors || [];

  return <div className="page">
    <PageHead title="AI-Based Site Recommendation" sub="Define the study region and facility requirements, tune the assessment weights and see ranked candidate screening zones recalculated from SRTM terrain, WorldCover land cover, mapped waterbodies, NASA POWER climate and regional CEA context.">
      <Tag t="Preliminary Assessment" /></PageHead>
    <Disclaimer>Results are <b>preliminary site-screening guidance</b>, not statutory site approval. Candidate zones are model-derived hypothetical screening areas — nothing here verifies water supply, spare grid capacity or land availability.</Disclaimer>
    <ErrorBox e={r.error} />
    <div className="grid" style={{ gridTemplateColumns: "minmax(300px,340px) minmax(0,1fr)" }}>
      <div className="col">
        <Card title="1 · Study region" sub="Analysis sectors are grid divisions, not administrative boundaries">
          <div className="col">
            <select className="inp" aria-label="Study region" value={region?.sectorId || (region?.polygon ? "poly" : "all")} onChange={e => { const v = e.target.value; if (v === "all") setRegion(null); else if (v === "poly") return; else { const s = sectors.find((x: any) => x.id === v); setRegion({ sectorId: v, name: s.name + " sector", bbox: s.bbox }); } }}>
              <option value="all">Entire Hyderabad raster tile (78–79°E, 17–18°N)</option>{sectors.map((s: any) => <option key={s.id} value={s.id}>{s.name} sector · mean {s.score.toFixed(0)}</option>)}{region?.polygon && <option value="poly">User-drawn area</option>}</select>
            <div className="row"><button className={`btn sm ${tool === "rect" ? "on" : ""}`} onClick={() => setTool(tool === "rect" ? "none" : "rect")}><Icon n="pencil" s={13} />Draw rectangle</button><button className={`btn sm ${tool === "polygon" ? "on" : ""}`} onClick={() => setTool(tool === "polygon" ? "none" : "polygon")}><Icon n="pencil" s={13} />Draw polygon</button>{region && <button className="btn sm" onClick={() => setRegion(null)}><Icon n="reset" s={13} />Clear</button>}</div>
            {tool === "polygon" && <div className="xs muted">Click to add vertices · double-click to finish</div>}{tool === "rect" && <div className="xs muted">Drag on the map to draw a rectangle</div>}
            <div className="xs muted">Outside the raster tile only waterbodies and basemap are available (no full-resolution assessment).</div></div></Card>
        <Card title="2 · Facility requirements" tag="User Assumption">
          <div className="col"><Slider label="Proposed IT load" unit="MW" value={inputs.it_load_mw} min={1} max={200} onChange={(v: number) => setInputs({ ...inputs, it_load_mw: v })} />
            <Slider label="Required land area" unit="ha" value={landHa} min={2} max={80} onChange={setLandHa} hint={d ? `Window ≈ ${d.window_cells}×${d.window_cells} cells (${(d.window_cells * 0.27).toFixed(1)} km)` : ""} />
            <Slider label="Water priority (WUE)" unit="L/kWh" value={inputs.wue_l_per_kwh} min={0} max={3} step={0.05} onChange={(v: number) => setInputs({ ...inputs, wue_l_per_kwh: v })} hint="Used for demand context in the explanation panels" />
            {d && <div className="xs muted">Facility demand: <b>{nf(d.requirements.electricity_mwh)} MWh/yr</b> electricity · {nf(d.requirements.water_m3)} m³/yr water</div>}</div></Card>
        <Card title="3 · Environmental priorities" sub={`Assessment weights (normalised to 100%; sum now ${(wsum * 100).toFixed(0)}%)`} tag="Planning Baseline">
          <div className="seg" style={{ marginBottom: 10 }}>{[["balanced", "Balanced"], ["water", "Water"], ["terrain", "Terrain"], ["carbon", "Carbon"]].map(([k, l]) => <button key={k} onClick={() => setPreset(k)}>{l}</button>)}</div>
          <div className="col" style={{ gap: 10 }}>{FACTORS.map(f => <div key={f}><div className="field"><label><span><i style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: FACTOR_COLOR[f], marginRight: 6 }} />{FACTOR_LABEL[f]}</span><span className="u">{(weights[f] / wsum * 100).toFixed(0)}%</span></label>
            <input type="range" min={0} max={0.6} step={0.01} value={weights[f]} style={{ ["--p" as any]: weights[f] / 0.6 * 100 + "%" }} aria-label={FACTOR_LABEL[f] + " weight"} onChange={e => setWeights({ ...weights, [f]: +e.target.value })} /></div></div>)}</div>
          <button className="btn sm" style={{ marginTop: 10 }} onClick={() => setWeights(DEFAULT_WEIGHTS)}><Icon n="reset" s={13} />Reset to 30/15/20/15/10/10</button></Card>
      </div>
      <div className="col">
        <Card flat style={{ height: 600 }}>
          <MapView center={[78.5, 17.5]} zoom={8.6} images={images as any} showWater={layers.water} basemap={bm} markers={markers} polygons={polygons as any} draw={tool}
            onDraw={ring => { setRegion({ name: "User-drawn area", polygon: [...ring, ring[0]] }); setTool("none"); }}
            onMarker={m => setSel(m.id)} onClick={(lo, la) => tool === "none" && evalClick(lo, la)}
            hoverInfo={(lo, la, wb) => <div><b>{la.toFixed(4)}°N, {lo.toFixed(4)}°E</b>{wb ? <div>Waterbody {wb.name || "(unnamed)"} · {nf(wb.area_ha, 2)} ha · {wb.type}<div className="xs muted">Context only — not a verified water supply</div></div> : <div className="xs muted">Click to evaluate this location</div>}</div>}>
            <MapLayerPanel layers={layers} setLayers={setLayers} opacity={op} setOpacity={setOp} basemap={bm} setBasemap={setBm}
              items={[["suit", "Suitability heatmap"], ["risk", "Environmental risk"], ["landcover", "Land cover"], ["elevation", "Elevation / hillshade"], ["water", "Waterbodies"]]} />
            <SuitLegend />
            {probe && !probe.loading && !probe.error && <div className="map-panel" style={{ right: 56, top: 12, width: 250 }}>
              <div className="row"><b>Location probe</b><button className="iconbtn right" style={{ width: 24, height: 24 }} onClick={() => setProbe(null)} aria-label="Close"><Icon n="x" s={12} /></button></div>
              {probe.inside_raster === false ? <div className="xs" style={{ marginTop: 4 }}>{probe.message}</div> : <><div className="big-score" style={{ fontSize: 32 }}>{probe.score.toFixed(1)}</div>{classPill(probe.cls)}
                <div className="xs muted" style={{ margin: "6px 0" }}>{probe.lat.toFixed(4)}°N {probe.lon.toFixed(4)}°E · {probe.area_ha.toFixed(0)} ha window</div>
                {FACTORS.map(f => <div key={f} className="row xs" style={{ justifyContent: "space-between" }}><span>{FACTOR_LABEL[f]}</span><b>{probe.factors[f].toFixed(0)}</b></div>)}
                <button className="btn sm primary" style={{ width: "100%", marginTop: 8 }} onClick={() => { setSite({ lon: probe.lon, lat: probe.lat }); nav("/explain"); }}>Explain this location</button></>}</div>}
            {probe?.loading && <div className="map-panel" style={{ right: 56, top: 12 }}>Evaluating…</div>}
            {layers.landcover && meta.data && <div style={{ position: "absolute", left: 12, bottom: 100 }}><LcLegend colors={meta.data.lc_colors} names={meta.data.lc_classes} /></div>}
          </MapView></Card>
        <div className="grid g-1-2">
          <Card title="Candidate screening zones" sub="Hypothetical model-derived areas — select to inspect" tag="Preliminary Assessment">
            {!d ? <Skeleton h={220} /> : <div className="col">{["A", "B", "C"].map(z => { const Z = d.zones[z]; if (!Z) return null; return <button key={z} className="card" style={{ textAlign: "left", background: sel === "Z:" + z ? "rgba(40,123,255,.18)" : "rgba(5,15,30,.45)", borderColor: sel === "Z:" + z ? ZC[z] : undefined, cursor: "pointer" }} onClick={() => setSel("Z:" + z)}>
              <div className="row"><span className="kico" style={{ background: ZC[z] + "30", color: ZC[z], fontWeight: 800 }}>{z}</span><div><b>Candidate Zone {z}</b><div className="xs muted">{Z.profile}</div></div><div className="right" style={{ textAlign: "right" }}><b style={{ fontSize: 22, color: scoreColor(Z.score) }}>{Z.score.toFixed(1)}</b><div>{classPill(Z.cls)}</div></div></div>
              <div className="xs muted" style={{ marginTop: 6 }}>{Z.lat.toFixed(4)}°N, {Z.lon.toFixed(4)}°E · {Z.elevation_m.toFixed(0)} m · slope {Z.slope_deg.toFixed(1)}°</div></button>; })}</div>}</Card>
          <Card title={cur ? (sel.startsWith("Z:") ? `Zone ${sel.slice(2)} assessment` : `Ranked window #${cur.rank} assessment`) : "Assessment"} sub="Computed from the underlying raster features and configured weights" tag={["Derived Analysis", "Model Estimate"]}>
            {!cur ? <Skeleton h={220} /> : <div className="grid g2"><div className="col"><div className="row"><div className="big-score">{cur.score.toFixed(1)}</div><div>{classPill(cur.cls)}<div className="xs muted">Overall suitability</div></div></div>
              <div className="list">{[["Land assessment", "land_cover", `${Object.entries(cur.land_cover).sort((a: any, b: any) => b[1] - a[1]).slice(0, 2).map(([k, v]: any) => `${k} ${(v * 100).toFixed(0)}%`).join(", ")}`], ["Terrain assessment", "terrain", `${cur.elevation_m.toFixed(0)} m · slope ${cur.slope_deg.toFixed(1)}° · ${cur.hand_m.toFixed(0)} m above nearest large water`], ["Climate assessment", "climate", `${(cur.climate.hot_share * 365.25).toFixed(0)} days/yr ≥ 35 °C (elevation-adjusted)`], ["Water context", "water", `Nearest ≥10 ha waterbody ${(cur.dist_large_water_m / 1000).toFixed(1)} km · ${cur.water_ha_5km.toFixed(0)} ha within ~5 km`], ["Electricity context", "electricity", "Telangana CEA energy-not-supplied record (state-level)"], ["Carbon context", "carbon", "CEA-listed Telangana fleet intensity"]].map(([t, k, s]: any) => <div key={k}><div className="row" style={{ justifyContent: "space-between" }}><b style={{ fontSize: 12.5 }}>{t}</b><b style={{ color: scoreColor(cur.factors[k]) }}>{cur.factors[k].toFixed(0)}</b></div><div className="meter"><i style={{ width: cur.factors[k] + "%", background: scoreColor(cur.factors[k]) }} /></div><div className="xs muted">{s}</div></div>)}</div></div>
              <div className="col"><Radar height={250} axes={FACTORS.map(f => FACTOR_LABEL[f].replace(" & elevation", "").replace(" context", ""))} series={[{ name: "Selected", color: "#29c5e8", values: FACTORS.map(f => cur.factors[f]) }]} />
                <button className="btn primary" onClick={() => { setSite({ lon: cur.lon, lat: cur.lat }); nav("/explain"); }}>Why this score? →</button></div></div>}</Card></div>
      </div></div>
    <div className="grid g3">
      <ChartCard title="Ranked candidate locations" sub="Top windows by mean suitability (min. separation 5 km)" tag="Preliminary Assessment" h={300}>
        {!d ? <Skeleton h={280} /> : <BarChart horizontal height={290} labelWidth={118} domain={[0, 100]} selected={cur && !sel.startsWith("Z:") ? `#${cur.rank} ${cur.lat.toFixed(2)}°N` : undefined}
          rows={d.candidates.map((c: any) => ({ label: `#${c.rank} ${c.lat.toFixed(2)}°N`, values: { s: c.score }, note: `${c.lon.toFixed(3)}°E · ${c.cls}` }))} keys={[{ id: "s", name: "Score", color: "#29c5e8" }]} fmt={v => v.toFixed(1)}
          onSelect={row => setSel("C:" + row.label.slice(1).split(" ")[0])} />}</ChartCard>
      <ChartCard title="Regional comparison" sub="Mean suitability by analysis sector (3×3 grid)" tag="Derived Analysis" h={300}>
        {!d ? <Skeleton h={280} /> : <BarChart horizontal height={290} labelWidth={118} domain={[0, 100]} rows={sectors.map((s: any) => ({ label: s.name, values: { m: s.score, p: s.score_p90 } }))} keys={[{ id: "m", name: "Mean", color: "#287bff" }, { id: "p", name: "90th percentile", color: "#18b99a" }]} fmt={v => v.toFixed(0)} showValues={false}
          onSelect={row => { const s = sectors.find((x: any) => x.name === row.label); setRegion({ sectorId: s.id, name: s.name + " sector", bbox: s.bbox }); }} />}</ChartCard>
      <ChartCard title="Suitability classes" sub="Share of feasible grid cells in the selected region" tag="Derived Analysis" h={300}>
        {!d ? <Skeleton h={280} /> : <Donut height={280} rings={[{ name: "Class", items: [{ label: "High (≥ 65)", value: d.class_share.High, color: "#20c997" }, { label: "Moderate (45–65)", value: d.class_share.Moderate, color: "#f5b942" }, { label: "Low (< 45)", value: d.class_share.Low, color: "#f06565" }] }]} center={{ top: nf(d.region_cells), bottom: "feasible cells" }} fmt={v => v.toFixed(1)} unit="%" />}</ChartCard>
    </div>
    <div className="grid g3">
      <Card title="Positive suitability factors" sub="Relative to the regional average (top-ranked window)" tag="Model Estimate">{!d ? <Skeleton h={140} /> : <div className="list">{d.positives.map((p: any) => <div className="li" key={p.key}><span className="ic ic-pos">+</span><div><b>{p.label}</b> scores {p.score.toFixed(0)}<div className="xs">{p.relative_points >= 0 ? "+" : ""}{p.relative_points.toFixed(2)} pts vs regional mean</div></div></div>)}</div>}</Card>
      <Card title="Environmental risks" sub="Factors below the regional average" tag="Model Estimate">{!d ? <Skeleton h={140} /> : <div className="list">{d.risks.map((p: any) => <div className="li" key={p.key}><span className="ic ic-neg">!</span><div><b>{p.label}</b> scores {p.score.toFixed(0)}<div className="xs">{p.relative_points.toFixed(2)} pts vs regional mean</div></div></div>)}{!d.risks.length && <div className="muted">No factor sits below the regional mean for this window.</div>}</div>}</Card>
      <Card title="Data coverage, confidence & verification" tag="Regional Coverage Indicator">{!d ? <Skeleton h={140} /> : <div className="col"><div className="row"><b>Overall model confidence</b><b className="right" style={{ color: "#f5b942" }}>{(d.confidence.overall * 100).toFixed(0)}%</b></div>
        {FACTORS.map(f => <div key={f} className="row xs" style={{ gap: 8 }}><span style={{ width: 130 }}>{FACTOR_LABEL[f]}</span><div className="meter" style={{ flex: 1 }}><i style={{ width: d.confidence.per_factor[f] * 100 + "%", background: FACTOR_COLOR[f] }} /></div><b>{(d.confidence.per_factor[f] * 100).toFixed(0)}%</b></div>)}
        <div className="hr" /><div className="xs muted">Needs verification before any decision:</div><ul className="xs" style={{ margin: 0, paddingLeft: 18, color: "#a9bcd2" }}>{d.verification.map((v: string) => <li key={v}>{v}</li>)}</ul></div>}</Card>
    </div>
  </div>;
}
