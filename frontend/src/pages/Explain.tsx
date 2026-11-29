import React, { useMemo, useState } from "react";
import { usePost } from "../hooks/useApi";
import { useApp, DEFAULT_WEIGHTS } from "../hooks/store";
import { Card, Slider, Skeleton, ErrorBox, PageHead, Tag, Disclaimer, Seg, Icon, classPill, SourceList } from "../components/ui";
import { ChartCard, BarChart, Radar, Gauge, Waterfall } from "../charts";
import { FACTORS, FACTOR_LABEL, FACTOR_COLOR, nf, riskColor } from "../services/format";

export default function Explain() {
  const { weights, setWeights, inputs, landHa, zone, setZone, site } = useApp();
  const [mode, setMode] = useState<"zone" | "site">(site ? "site" : "zone"); const [open, setOpen] = useState<string>("land_cover");
  const body = useMemo(() => ({ weights, it_load_mw: inputs.it_load_mw, pue: inputs.pue, utilisation_pct: inputs.utilisation_pct, wue_l_per_kwh: inputs.wue_l_per_kwh, required_land_ha: landHa, ...(mode === "site" && site ? { lon: site.lon, lat: site.lat } : { zone }) }), [weights, inputs, landHa, zone, mode, site]);
  const r = usePost<any>("/api/explain", body, 300); const d = r.data;
  const wsum = FACTORS.reduce((a, f) => a + weights[f], 0);
  const contrib = d?.contributions || [];
  const pos = contrib.filter((c: any) => c.relative_points >= 0).reduce((a: number, c: any) => a + c.relative_points, 0), neg = contrib.filter((c: any) => c.relative_points < 0).reduce((a: number, c: any) => a + c.relative_points, 0);
  return <div className="page">
    <PageHead title="Explainable AI" sub="Why this location scores the way it does — exact factor contributions of the weighted model plus exact Shapley values for a trained gradient-boosting surrogate. Nothing here is random or templated.">
      <Tag t="Model Estimate" /></PageHead>
    <div className="row"><Seg value={mode} onChange={setMode} options={[{ v: "zone", l: "Candidate zone" }, ...(site ? [{ v: "site", l: `Selected location (${site.lat.toFixed(3)}°N, ${site.lon.toFixed(3)}°E)` }] : [])]} />
      {mode === "zone" && <Seg value={zone} onChange={setZone} options={[{ v: "A", l: "Zone A" }, { v: "B", l: "Zone B" }, { v: "C", l: "Zone C" }]} />}
      {d && <span className="chip">Location <b>{d.site.lat.toFixed(4)}°N, {d.site.lon.toFixed(4)}°E</b> · {d.site.elevation_m.toFixed(0)} m · slope {d.site.slope_deg.toFixed(1)}°</span>}</div>
    <ErrorBox e={r.error} />
    <div className="grid" style={{ gridTemplateColumns: "minmax(280px,320px) minmax(0,1fr)" }}>
      <div className="col">
        <Card title="Assessment weights" sub="Change a weight — explanations recalculate" tag="Planning Baseline">
          <div className="col" style={{ gap: 10 }}>{FACTORS.map(f => <div className="field" key={f}><label><span><i style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: FACTOR_COLOR[f], marginRight: 6 }} />{FACTOR_LABEL[f]}</span><span className="u">{(weights[f] / wsum * 100).toFixed(0)}%</span></label>
            <input type="range" min={0} max={0.6} step={0.01} value={weights[f]} style={{ ["--p" as any]: weights[f] / 0.6 * 100 + "%" }} aria-label={FACTOR_LABEL[f] + " weight"} onChange={e => setWeights({ ...weights, [f]: +e.target.value })} /></div>)}
            <button className="btn sm" onClick={() => setWeights(DEFAULT_WEIGHTS)}><Icon n="reset" s={13} />Reset weights</button></div></Card>
        <Card title="Model confidence" tag="Model Estimate">{!d ? <Skeleton h={160} /> : <div className="col"><Gauge value={d.confidence.overall * 100} label={d.confidence.level + " confidence"} color="#f5b942" size={170} />
          <div className="xs muted">Confidence is the weight-averaged data confidence of the six factors. It is lowest for single-cell climate and state-level electricity/carbon context.</div></div>}</Card>
        <Card title="Surrogate model" sub="Trained to reproduce the weighted score" tag="Model Estimate">{!d ? <Skeleton h={120} /> : <div className="list xs">
          <div><b>{d.shap.model}</b></div><div>Spatial hold-out R² <b>{d.shap.surrogate_r2_spatial_holdout.toFixed(3)}</b> · MAE <b>{d.shap.surrogate_mae.toFixed(2)}</b> pts</div><div>Trained on {nf(d.shap.n_train)} northern cells, tested on {nf(d.shap.n_test)} southern cells (spatial block split).</div>
          <div>Additivity check: base {d.shap.base_value.toFixed(2)} + Σφ = {(d.shap.prediction).toFixed(2)} (residual {Math.abs(d.shap.additivity_residual).toExponential(1)})</div></div>}</Card>
      </div>
      <div className="col">
        <div className="grid g3">
          <Card title="Overall suitability" tag="Derived Analysis">{!d ? <Skeleton h={150} /> : <div className="col" style={{ alignItems: "center" }}><Gauge value={d.score} label={d.score_class + " suitability"} size={190} /><div className="xs muted">Σ weight × factor score · surrogate predicts {d.shap.prediction.toFixed(1)}</div></div>}</Card>
          <Card title="Positive vs negative drivers" sub="Points relative to the regional mean" tag="Model Estimate">{!d ? <Skeleton h={150} /> : <BarChart height={190} diverging fmt={v => (v >= 0 ? "+" : "") + v.toFixed(1)} rows={[{ label: "Positive", values: { v: pos } }, { label: "Negative", values: { v: neg } }]} keys={[{ id: "v", name: "pts" }]} domain={[Math.min(neg * 1.3, -1), Math.max(pos * 1.3, 1)]} />}</Card>
          <ChartCard title="Suitability radar" sub="Selected location vs regional mean" tag="Derived Analysis" h={190}>{!d ? <Skeleton h={190} /> : <Radar height={190} axes={d.radar.axes.map((a: string) => a.split(" ")[0])} series={[{ name: "Region mean", color: "#6f87a3", values: d.radar.region_mean, fill: false, dashed: true }, { name: "Location", color: "#29c5e8", values: d.radar.site }]} />}</ChartCard>
        </div>
        <div className="grid g2">
          <ChartCard title="Feature importance — factor contributions" sub="w × (factor score − regional mean) · exact for the additive model" tag="Derived Analysis" h={290}>
            {!d ? <Skeleton h={270} /> : <BarChart horizontal diverging height={280} labelWidth={130} fmt={v => (v >= 0 ? "+" : "") + v.toFixed(2)} rows={[...contrib].sort((a: any, b: any) => Math.abs(b.relative_points) - Math.abs(a.relative_points)).map((c: any) => ({ label: c.label, values: { v: c.relative_points }, note: `weight ${(c.weight * 100).toFixed(0)}% · score ${c.score.toFixed(0)} (mean ${c.region_mean_score.toFixed(0)})` }))} keys={[{ id: "v", name: "pts" }]} onSelect={row => setOpen(contrib.find((c: any) => c.label === row.label).key)} />}</ChartCard>
          <ChartCard title="Exact Shapley values — surrogate model" sub="Feature-level attribution in score points vs the background mean" tag="Model Estimate" h={290}>
            {!d ? <Skeleton h={270} /> : <BarChart horizontal diverging height={280} labelWidth={170} fmt={v => (v >= 0 ? "+" : "") + v.toFixed(2)} rows={[...d.shap.features].sort((a: any, b: any) => Math.abs(b.shap) - Math.abs(a.shap)).slice(0, 9).map((f: any) => ({ label: f.label.replace(" fraction", ""), values: { v: f.shap }, note: `value ${f.value.toFixed(f.value < 5 ? 2 : 0)}` }))} keys={[{ id: "v", name: "φ (pts)" }]} />}</ChartCard>
        </div>
        <div className="grid g2">
          <ChartCard title="Points contributed by each factor" sub={`Waterfall from 0 to the overall score ${d ? d.score.toFixed(1) : ""}`} tag="Derived Analysis" h={260}>
            {!d ? <Skeleton h={240} /> : <Waterfall height={245} fmt={v => v.toFixed(1)} steps={[...contrib.map((c: any) => ({ label: c.label.split(" ")[0], value: c.points, color: FACTOR_COLOR[c.key] })), { label: "Score", value: d.total_points, total: true }]} />}</ChartCard>
          <ChartCard title="Risk contribution" sub="Risk index per hazard at this location (0 = none, 100 = severe)" tag="Derived Analysis" h={260}>
            {!d ? <Skeleton h={240} /> : <BarChart horizontal height={245} labelWidth={170} domain={[0, 100]} fmt={v => v.toFixed(0)} rows={d.risks.map((x: any) => ({ label: x.label.split("(")[0].trim(), values: { r: x.risk }, note: `${x.value.toFixed(1)} ${x.unit}` }))} keys={[{ id: "r", name: "Risk", color: "#f06565" }]} />}</ChartCard>
        </div>
      </div></div>
    <Card title="Interactive factor explanations" sub="Select a factor — text is generated from this location's actual values" tag="Model Estimate">
      {!d ? <Skeleton h={160} /> : <div className="grid g-1-2"><div className="col" style={{ gap: 6 }}>{d.text.map((t: any) => { const k = FACTORS.find(f => FACTOR_LABEL[f].toLowerCase().startsWith(t.factor.toLowerCase().split(" ")[0])) || ""; return <button key={t.factor} className="btn" style={{ justifyContent: "flex-start", borderColor: open === k ? "#29c5e8" : undefined, background: open === k ? "rgba(41,197,232,.14)" : undefined }} onClick={() => setOpen(k)}><span className={`ic ${t.sentiment === "positive" ? "ic-pos" : t.sentiment === "negative" ? "ic-neg" : "ic-neu"}`} style={{ width: 18, height: 18, borderRadius: 6, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 700 }}>{t.sentiment === "positive" ? "+" : t.sentiment === "negative" ? "−" : "•"}</span>{t.factor}</button>; })}</div>
        <div className="card" style={{ background: "rgba(5,15,30,.45)" }}>{(() => { const t = d.text.find((x: any) => FACTORS.find(f => FACTOR_LABEL[f].toLowerCase().startsWith(x.factor.toLowerCase().split(" ")[0])) === open) || d.text[0]; const c = contrib.find((x: any) => x.key === open) || contrib[0];
          return <><div className="row"><h3>{t.factor}</h3><Tag t="Model Estimate" /><span className="right big-score" style={{ fontSize: 30 }}>{c.score.toFixed(0)}</span></div><p style={{ color: "#c8d7ea", fontSize: 14 }}>{t.text}</p>
            <div className="grid g3 xs"><div className="card" style={{ padding: 10 }}>Weight<br /><b style={{ fontSize: 16 }}>{(c.weight * 100).toFixed(0)}%</b></div><div className="card" style={{ padding: 10 }}>Points<br /><b style={{ fontSize: 16 }}>{c.points.toFixed(2)}</b> / {c.max_points.toFixed(0)}</div><div className="card" style={{ padding: 10 }}>vs regional mean<br /><b style={{ fontSize: 16, color: c.relative_points >= 0 ? "#4fe3b5" : "#ff8f8f" }}>{c.relative_points >= 0 ? "+" : ""}{c.relative_points.toFixed(2)}</b></div></div></>; })()}</div></div>}</Card>
    <div className="grid g3">
      <Card title="Dataset sources" tag="Observed Data">{!d ? <Skeleton h={160} /> : <SourceList items={d.sources} />}</Card>
      <Card title="Model methodology" tag="Derived Analysis"><div className="list xs"><div><b>1 · Factor scoring.</b> Six sub-scores (0–100) from WorldCover fractions, SRTM slope/height-above-water, lapse-rate-adjusted NASA POWER climate, waterbody proximity/density, CEA reliability and CEA fleet carbon intensity.</div><div><b>2 · Weighted sum.</b> Score = Σ w<sub>k</sub> s<sub>k</sub> with weights from <code>suitability_weights.json</code>.</div><div><b>3 · Surrogate.</b> A gradient-boosting model learns the score from 12 raw features; exact Shapley values enumerate all 4,096 feature coalitions.</div><div><b>4 · Explanation text.</b> Sentences are templates filled with the location's computed values.</div></div></Card>
      <Card title="Missing information" sub="Needed before this could support a decision" tag="Preliminary Assessment">{!d ? <Skeleton h={160} /> : <ul className="xs" style={{ margin: 0, paddingLeft: 18, color: "#a9bcd2", display: "flex", flexDirection: "column", gap: 6 }}>{d.missing.map((m: string) => <li key={m}>{m}</li>)}</ul>}</Card>
    </div>
    <Disclaimer>Mapped waterbodies provide geographical context but do not establish available water supply. Regional electricity statistics provide context but do not confirm local grid-connection capacity.</Disclaimer>
  </div>;
}
