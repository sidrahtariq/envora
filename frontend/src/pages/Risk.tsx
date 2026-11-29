import React, { useMemo, useState } from "react";
import { useGet, usePost } from "../hooks/useApi";
import { useApp } from "../hooks/store";
import { Card, Slider, Skeleton, ErrorBox, PageHead, Tag, Seg, Disclaimer, Kpi, Icon } from "../components/ui";
import { ChartCard, LineChart, BarChart, Heatmap, Gauge, Radar } from "../charts";
import { nf, compact, riskColor, riskClass } from "../services/format";

const VARS = [["T2M", "Mean T"], ["T2M_MAX", "Max T"], ["T2M_MIN", "Min T"], ["PRECTOTCORR", "Rain"], ["RH2M", "Humidity"], ["WS10M", "Wind"], ["ALLSKY_SFC_SW_DWN", "Solar"]];
const mname = (s: string) => { const [y, m] = s.split("-"); return new Date(+y, +m - 1).toLocaleString("en", { month: "short" }) + " " + y.slice(2); };

export default function Risk() {
  const [tab, setTab] = useState("climate"); const sum = useGet<any>("/api/risk/summary"); const mat = useGet<any>("/api/risk/matrix");
  const { inputs } = useApp();
  const el = usePost<any>("/api/risk/electricity", { inputs, horizon: 10 }, 200);
  const cl = sum.data?.climate;
  const gwBody = useMemo(() => ({ inputs }), [inputs]);
  const gwq = usePost<any>("/api/risk/groundwater", gwBody, 200);
  return <div className="page">
    <PageHead title="Future Risk Prediction" sub="Historical trends, statistical forecasts with uncertainty, and clearly labelled planning scenarios for climate, electricity and groundwater risk.">
      <Tag t="Forecast" /></PageHead>
    <Disclaimer>Climate analysis uses <b>one NASA POWER grid cell (17.385°N, 78.4867°E)</b> and about 11.9 years of data — a Regional Coverage Indicator, not a district-wide projection. Electricity uses 7 CEA report months. Groundwater panels are an <b>Illustrative Scenario</b>; no groundwater time series is claimed.</Disclaimer>
    <ErrorBox e={sum.error || el.error || gwq.error} />
    <div className="grid g4">
      <Card title="Climate risk" tag="Derived Analysis">{!cl ? <Skeleton h={130} /> : <div className="col" style={{ alignItems: "center" }}><Gauge value={cl.overall_score} label={cl.overall_class} color={riskColor(cl.overall_score)} size={150} /></div>}</Card>
      <Card title="Electricity risk" tag="Derived Analysis">{!el.data ? <Skeleton h={130} /> : <div className="col" style={{ alignItems: "center" }}><Gauge value={el.data.overall_score} label={el.data.overall_class} color={riskColor(el.data.overall_score)} size={150} /></div>}</Card>
      <Card title="Groundwater planning risk" tag="Illustrative Scenario">{!gwq.data ? <Skeleton h={130} /> : (() => { const p = gwq.data.profiles.find((x: any) => x.id === "moderate"); const e = p.stage_with_dc[p.stage_with_dc.length - 1]; const s = Math.min(100, Math.max(0, e < 70 ? e / 70 * 33 : e < 90 ? 33 + (e - 70) / 20 * 33 : 66 + (e - 90) / 10 * 34)); return <div className="col" style={{ alignItems: "center" }}><Gauge value={s} label={p.class_end} color={riskColor(s)} size={150} sub={`${e.toFixed(0)}% stage in ${gwq.data.horizon} yr`} /></div>; })()}</Card>
      <ChartCard title="Environmental risk heatmap" sub="Category × planning horizon (0–100)" tag="Forecast" h={150}>{!mat.data ? <Skeleton h={130} /> : <Heatmap rows={mat.data.rows.map((r: any) => r.category.replace("Electricity: facility share of state requirement", "Electricity share").replace("Electricity reliability (energy not supplied)", "Electricity reliability").replace(" (moderate scenario)", "").replace(" (hot days)", ""))} cols={mat.data.columns} values={mat.data.rows.map((r: any) => r.values)} cellH={24} labelW={120} />}</ChartCard>
    </div>
    <Seg value={tab} onChange={setTab} options={[{ v: "climate", l: "Climate" }, { v: "electricity", l: "Electricity" }, { v: "groundwater", l: "Groundwater scenario" }]} />
    {tab === "climate" && <Climate sum={sum.data} />}
    {tab === "electricity" && <Electricity d={el.data} />}
    {tab === "groundwater" && <Groundwater />}
  </div>;
}

function Climate({ sum }: { sum: any }) {
  const [v, setV] = useState("T2M"); const [hz, setHz] = useState(60); const [tIdx, setTIdx] = useState(11);
  const f = useGet<any>(`/api/risk/climate?var=${v}&horizon=${hz}`); const d = f.data; const cr = sum?.climate;
  const hist = d?.history || [], fc = d?.forecast || [];
  const lastH = hist[hist.length - 1]; const sel = fc[Math.min(tIdx, fc.length - 1)];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const yearly = cr?.yearly || [];
  const prof = sum?.profile?.monthly || [];
  const norm = (k: string) => { const a = prof.map((m: any) => m[k]); const mn = Math.min(...a), mx = Math.max(...a); return prof.map((m: any) => ({ x: m.MO, y: (m[k] - mn) / (mx - mn || 1) })); };
  return <>
    <div className="row"><Seg value={v} onChange={(x: string) => { setV(x); setTIdx(11); }} options={VARS.map(([k, l]) => ({ v: k, l }))} /><Seg value={hz} onChange={setHz} options={[{ v: 24, l: "2 yr" }, { v: 60, l: "5 yr" }, { v: 120, l: "10 yr" }]} /></div>
    <div className="grid g-3-1">
      <ChartCard title={d ? `${d.label} — history, fit and forecast` : "Forecast"} sub={d ? `Monthly · ${d.unit} · drag to zoom, double-click to reset · ${d.model.name}` : ""} tag={["Observed Data", "Forecast"]} h={380}>
        {!d ? <Skeleton h={360} /> : <LineChart height={362} yFmt={x => x.toFixed(d.unit === "mm" ? 0 : 1)} yLabel={d.unit}
          markers={[{ x: new Date(fc[0].date), label: "Forecast start", color: "#6ff0a8" }, ...(sel ? [{ x: new Date(sel.date), label: "Selected", color: "#f5b942" }] : [])]}
          series={[{ id: "h", name: "Observed (monthly)", color: "#29c5e8", area: true, data: hist.map((p: any) => ({ x: new Date(p.date), y: p.value })) },
            { id: "fit", name: "Model fit", color: "#287bff", dashed: true, width: 1.5, data: hist.map((p: any) => ({ x: new Date(p.date), y: p.fitted })) },
            { id: "f", name: "Forecast (95% interval)", color: "#20c997", band: true, area: false, data: [{ x: new Date(lastH.date), y: lastH.value, lo: lastH.value, hi: lastH.value }, ...fc.map((p: any) => ({ x: new Date(p.date), y: p.mean, lo: p.lo, hi: p.hi }))] },
            { id: "clim", name: "Seasonal climatology (no trend)", color: "#f5b942", dashed: true, width: 1.4, data: d.climatology.map((p: any) => ({ x: new Date(p.date), y: p.mean })) }]} />}</ChartCard>
      <div className="col">
        <Card title="Model performance" sub={d ? `Hold-out: last ${d.backtest.holdout_months} months` : ""} tag="Model Estimate">{!d ? <Skeleton h={190} /> : <div className="list xs">
          {[["MAE", d.backtest.mae.toFixed(2) + " " + d.unit], ["RMSE", d.backtest.rmse.toFixed(2) + " " + d.unit], ["R² (hold-out)", d.backtest.r2.toFixed(2)], ["Climatology MAE", d.backtest.baseline_mae.toFixed(2)], ["Skill vs climatology", (d.backtest.skill_vs_climatology * 100).toFixed(0) + "%"], ["95% interval coverage", (d.backtest.interval_coverage_95 * 100).toFixed(0) + "%"]].map(([a, b]) => <div className="row" key={a} style={{ justifyContent: "space-between" }}><span>{a}</span><b>{b}</b></div>)}
          <div className="hr" /><div>Training period <b>{d.training.start.slice(0, 7)} → {d.training.end.slice(0, 7)}</b> ({d.training.months} months)</div><div>Prediction horizon <b>{d.horizon_months} months</b></div></div>}</Card>
        <Card title="Interactive forecast timeline" tag="Forecast">{!d ? <Skeleton h={120} /> : <div className="col">
          <input type="range" min={0} max={fc.length - 1} value={Math.min(tIdx, fc.length - 1)} style={{ ["--p" as any]: Math.min(tIdx, fc.length - 1) / (fc.length - 1) * 100 + "%" }} onChange={e => setTIdx(+e.target.value)} aria-label="Forecast month" />
          {sel && <div><div className="muted xs">{mname(sel.date.slice(0, 7))}</div><div className="big-score" style={{ fontSize: 34 }}>{sel.mean.toFixed(d.unit === "mm" ? 0 : 1)}<span style={{ fontSize: 14, color: "#a9bcd2" }}> {d.unit}</span></div><div className="xs">95% interval {sel.lo.toFixed(1)} – {sel.hi.toFixed(1)} {d.unit}</div></div>}
          <div className="disclaimer info xs">Trend {d.trend.per_decade >= 0 ? "+" : ""}{d.trend.per_decade.toFixed(2)} {d.unit}/decade (±{d.trend.se_per_decade.toFixed(2)}, p = {d.trend.p_value.toFixed(3)}). {d.backtest.skill_vs_climatology < 0.05 ? "The trend model adds little skill over climatology on the hold-out: treat the trend as a screening signal, not a projection." : "The model beats seasonal climatology on the hold-out period."}</div></div>}</Card>
      </div></div>
    <div className="grid g3">
      <ChartCard title="Hot days (Tmax ≥ 35 °C) per year" sub="NASA POWER · 2026 partial (to last valid day)" tag="Observed Data" h={260}>
        {!cr ? <Skeleton h={240} /> : <BarChart height={240} rows={yearly.map((y: any) => ({ label: String(y.year) + (y.complete ? "" : "*"), values: { a: y.hot35, b: y.hot40 } }))} keys={[{ id: "a", name: "≥ 35 °C", color: "#f5b942" }, { id: "b", name: "≥ 40 °C", color: "#f06565" }]} fmt={x => String(x)} showValues={false} yLabel="days" />}</ChartCard>
      <ChartCard title="Annual precipitation" sub="mm/year · complete years highlighted" tag="Observed Data" h={260}>
        {!cr ? <Skeleton h={240} /> : <LineChart height={240} xType="linear" xFmt={x => String(x)} zoomable={false} yFmt={x => x.toFixed(0)} series={[{ id: "p", name: "Precipitation", color: "#29c5e8", area: true, points: true, data: yearly.filter((y: any) => y.complete).map((y: any) => ({ x: y.year, y: y.precip })) }]} />}</ChartCard>
      <ChartCard title="Multi-variable seasonality" sub="Monthly climatology scaled 0–1 per variable" tag="Regional Coverage Indicator" h={260}>
        {!sum ? <Skeleton h={240} /> : <LineChart height={240} xType="linear" xFmt={x => months[Math.round(x) - 1] || ""} zoomable={false} yFmt={x => x.toFixed(1)} series={[{ id: "T2M", name: "Temp", color: "#f06565", data: norm("T2M") }, { id: "RH2M", name: "Humidity", color: "#29c5e8", data: norm("RH2M") }, { id: "PRECIP_MM", name: "Rain", color: "#287bff", data: norm("PRECIP_MM") }, { id: "WS10M", name: "Wind", color: "#18b99a", data: norm("WS10M") }, { id: "SOLAR", name: "Solar", color: "#f5b942", data: norm("SOLAR") }]} />}</ChartCard>
    </div>
    <Card title="Climate-risk indicators" sub="Thresholds are Planning Baselines in environmental_risk_profiles.json" tag="Derived Analysis">
      {!cr ? <Skeleton h={120} /> : <><table className="tbl"><thead><tr><th>Indicator</th><th className="n">Value</th><th>Thresholds (low | moderate | high)</th><th className="n">Score</th><th>Class</th></tr></thead><tbody>{cr.indicators.map((i: any) => <tr key={i.key}><td>{i.label}</td><td className="n"><b>{i.value.toFixed(1)}</b> {i.unit}</td><td className="xs muted">&lt; {i.thresholds[0]} | {i.thresholds[0]}–{i.thresholds[1]} | &gt; {i.thresholds[1]}</td><td className="n">{i.score.toFixed(0)}</td><td><b style={{ color: riskColor(i.score) }}>{i.class}</b></td></tr>)}</tbody></table><div className="xs muted" style={{ marginTop: 8 }}>{cr.note}</div></>}</Card>
  </>;
}

function Electricity({ d }: { d: any }) {
  const { inputs } = useApp();
  if (!d) return <Skeleton h={400} />;
  const cum = d.cumulative;
  return <>
    <div className="grid g2">
      <ChartCard title="Monthly energy requirement vs supplied — Telangana" sub="CEA · MU · monthly records only (no cumulative values mixed in)" tag="Observed Data" h={300}>
        <BarChart height={284} rows={d.monthly.map((m: any) => ({ label: mname(m.report_month), values: { r: m.energy_requirement_mu, s: m.energy_supplied_mu }, note: `Not supplied ${m.energy_not_supplied_mu} MU (${m.energy_not_supplied_pct}%)` }))} keys={[{ id: "r", name: "Requirement", color: "#287bff" }, { id: "s", name: "Supplied", color: "#29c5e8" }]} fmt={x => nf(x)} showValues={false} yLabel="MU" /></ChartCard>
      <ChartCard title="Cumulative year-to-date (separate series)" sub="April → report month · MU · CEA" tag="Observed Data" h={300}>
        <BarChart height={284} rows={cum.map((m: any) => ({ label: m.period_label.replace("April,", "Apr ").replace(" to ", "→").replace(",", " "), values: { r: m.energy_requirement_mu, s: m.energy_supplied_mu }, note: `Not supplied ${m.energy_not_supplied_mu} MU` }))} keys={[{ id: "r", name: "Requirement", color: "#8b7cf6" }, { id: "s", name: "Supplied", color: "#29c5e8" }]} fmt={x => compact(x)} showValues={false} yLabel="MU" /></ChartCard>
    </div>
    <div className="grid g-2-1">
      <ChartCard title="Forward-looking requirement scenarios" sub="Annualised Telangana requirement (MU) under Planning Baseline growth rates; facility share on tooltip" tag={["Planning Baseline", "Forecast"]} h={320}>
        <LineChart height={304} xType="linear" xFmt={x => "+" + x + " yr"} zoomable={false} yFmt={x => compact(x)} series={d.scenarios.map((s: any, i: number) => ({ id: s.id, name: `${s.name} (${s.growth_pct}%/yr)`, color: ["#20c997", "#287bff", "#f06565"][i], area: i === 1, data: d.years.map((y: number, j: number) => ({ x: y, y: s.requirement_mu[j] })) }))} /></ChartCard>
      <Card title="Electricity risk indicators" tag="Derived Analysis"><div className="col">
        {d.indicators.map((i: any) => <div key={i.label}><div className="row" style={{ justifyContent: "space-between" }}><span className="sm">{i.label}</span><b style={{ color: riskColor(i.score) }}>{i.class}</b></div><div className="meter"><i style={{ width: i.score + "%", background: riskColor(i.score) }} /></div><div className="xs muted">{i.value.toFixed(3)} {i.unit}</div></div>)}
        <div className="hr" /><div className="xs">Annualised Telangana requirement <b>{nf(d.base_year_requirement_mu)} MU</b> (mean of 7 months × 12; seasonal bias possible).</div>
        <div className="xs">Facility ({inputs.it_load_mw} MW IT) ≈ <b>{d.dc_share_pct.toFixed(3)}%</b> of that requirement.</div>
        <div className="xs">CEA-listed Telangana capacity context: <b>{nf(d.capacity_total_mw)} MW</b> ({Object.entries(d.capacity_context).map(([k, v]: any) => `${k.toLowerCase()} ${nf(v)}`).join(", ")}).</div>
        <div className="xs muted">{d.note}</div></div></Card></div>
    <ChartCard title="All-India monthly requirement (context)" sub="CEA · MU · All India vs Telangana share" tag="Observed Data" h={240}>
      <LineChart height={224} xType="linear" xFmt={x => ""} zoomable={false} yFmt={x => compact(x)} series={[{ id: "in", name: "All India (MU)", color: "#287bff", area: true, points: true, data: d.all_india_monthly.map((m: any, i: number) => ({ x: i, y: m.energy_requirement_mu })) }]} /></ChartCard>
  </>;
}

function Groundwater() {
  const { inputs } = useApp();
  const [start, setStart] = useState(45.91); const [rate, setRate] = useState<number | null>(null); const [hz, setHz] = useState(15); const [share, setShare] = useState(30); const [custom, setCustom] = useState(1.2);
  const body = useMemo(() => ({ inputs, start_stage: start, custom_rate: rate === null ? null : custom, horizon: hz, gw_share_pct: share }), [inputs, start, rate, custom, hz, share]);
  const g = usePost<any>("/api/risk/groundwater", body, 200); const d = g.data;
  const ev = useGet<any>("/api/overview");
  const evid = (ev.data?.groundwater.evidence || []);
  return <>
    <div className="disclaimer"><Icon n="info" s={16} /><div><b>Groundwater Planning Risk Scenario — Illustrative Scenario.</b> Profiles below are configurable planning assumptions of how the state-level stage of groundwater extraction might evolve. They are <b>not</b> observed groundwater measurements; the CGWB PDFs are quoted only where statements appear verbatim in the report text.</div></div>
    <div className="grid g-1-2">
      <Card title="Scenario assumptions" tag="User Assumption"><div className="col">
        <Slider label="Starting stage of extraction" unit="%" value={start} min={5} max={120} step={0.5} onChange={setStart} hint={d?.start_basis} />
        <Slider label="Planning horizon" unit="years" value={hz} min={3} max={30} onChange={setHz} />
        <Slider label="Share of facility water from groundwater" unit="%" value={share} min={0} max={100} onChange={setShare} />
        <label className="check"><input type="checkbox" checked={rate !== null} onChange={e => setRate(e.target.checked ? custom : null)} />Add a custom profile</label>
        {rate !== null && <Slider label="Custom annual change" unit="pts/yr" value={custom} min={-1} max={4} step={0.1} onChange={(x: number) => { setCustom(x); setRate(x); }} />}
        {d && <div className="xs muted">Facility groundwater draw ≈ <b>{d.dc_groundwater_mcm.toFixed(3)} MCM/yr</b> = +{d.dc_share_pts.toFixed(4)} pts of the state's extractable resource (18,443 MCM).</div>}</div></Card>
      <ChartCard title="Groundwater planning-risk profiles" sub="Stage of extraction (%) — low / moderate / high profiles with the facility's draw added" tag="Illustrative Scenario" h={340}>
        {!d ? <Skeleton h={320} /> : <LineChart height={322} xType="linear" xFmt={x => "+" + x + " yr"} zoomable={false} yFmt={x => x.toFixed(0) + "%"} refLines={[{ y: 70, label: "Semi-critical ≥ 70%", color: "#f5b942" }, { y: 90, label: "Critical ≥ 90%", color: "#f08a5d" }, { y: 100, label: "Over-exploited ≥ 100%", color: "#f06565" }, { y: d.hyderabad_stage_pct, label: "Hyderabad district 94% (CGWB 2023-24, observed)", color: "#8b7cf6" }]}
          series={d.profiles.map((p: any, i: number) => ({ id: p.id, name: `${p.name} (${p.rate >= 0 ? "+" : ""}${p.rate} pts/yr)`, color: ["#20c997", "#f5b942", "#f06565", "#8b7cf6"][i], area: p.id === "moderate", data: d.years.map((y: number, j: number) => ({ x: y, y: p.stage_with_dc[j] })) }))} />}</ChartCard></div>
    <div className="grid g3">
      <Card title="Profile outcomes" tag="Illustrative Scenario">{!d ? <Skeleton h={160} /> : <table className="tbl"><thead><tr><th>Profile</th><th className="n">End stage</th><th>Class</th></tr></thead><tbody>{d.profiles.map((p: any) => <tr key={p.id}><td>{p.name}</td><td className="n"><b>{p.stage_with_dc[p.stage_with_dc.length - 1].toFixed(1)}%</b></td><td>{p.class_end}</td></tr>)}</tbody></table>}</Card>
      <Card title="Observed evidence (CGWB Year Books)" sub="Statements quoted verbatim with PDF page references" tag="Observed Data"><div className="list xs scroll" style={{ maxHeight: 250 }}>{evid.filter((e: any) => /stage|extraction|availability/i.test(e.indicator)).map((e: any, i: number) => <div className="li" key={i}><span className="ic ic-neu"><Icon n="water" s={12} /></span><div>{e.statement}<div className="muted">{e.report_year} · PDF p.{e.pdf_page}</div></div></div>)}</div></Card>
      <Card title="How to read this" tag="Preliminary Assessment"><div className="list xs"><div>• The state stage of extraction was <b>45.91 %</b> in 2024-25, while the Hyderabad <i>district</i> was reported at <b>94–95 %</b> in the two earlier yearbooks.</div><div>• Profiles apply a constant annual change; they illustrate sensitivity, not expected outcomes.</div><div>• A facility's draw is tiny against the state resource but may be locally significant; district/mandal tables are needed to test that.</div></div></Card></div>
  </>;
}
