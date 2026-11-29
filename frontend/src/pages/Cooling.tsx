import React, { useMemo, useState } from "react";
import { usePost, useGet } from "../hooks/useApi";
import { useApp } from "../hooks/store";
import { Card, Slider, Skeleton, ErrorBox, PageHead, Tag, Disclaimer, Kpi, Icon, Seg } from "../components/ui";
import { ChartCard, BarChart, Radar, LineChart, Gauge } from "../charts";
import { nf, compact } from "../services/format";

const TC: Record<string, string> = { air: "#29c5e8", water: "#287bff", evaporative: "#18b99a", hybrid: "#8b7cf6" };
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export default function Cooling() {
  const { inputs, setInputs } = useApp(); const [scar, setScar] = useState(0.5); const [pri, setPri] = useState({ water: .35, energy: .30, climate: .20, simplicity: .15 }); const [cap, setCap] = useState<number | null>(null); const [sel, setSel] = useState<string | null>(null);
  const body = useMemo(() => ({ it_load_mw: inputs.it_load_mw, utilisation_pct: inputs.utilisation_pct, operating_hours_per_year: inputs.operating_hours_per_year, emission_factor_kg_per_kwh: inputs.emission_factor_kg_per_kwh, water_scarcity: scar, priorities: pri, wue_cap: cap }), [inputs, scar, pri, cap]);
  const r = usePost<any>("/api/cooling", body, 180); const d = r.data; const T = d?.technologies || [];
  const cur = T.find((t: any) => t.id === (sel || d?.recommended));
  const psum = Object.values(pri).reduce((a, b) => a + b, 0);
  const c = d?.climate;
  return <div className="page">
    <PageHead title="Smart Cooling Advisor" sub="Compares air-cooled, water-cooled, evaporative and hybrid cooling for the Hyderabad climate record using editable Reference Benchmarks — then ranks them against your water constraint and priorities.">
      <Tag t="Reference Benchmark" /></PageHead>
    <Disclaimer>{d?.disclaimer || "Benchmark ranges are illustrative starter planning assumptions, not vendor specifications or measured performance at the proposed site."} Climate input is a <b>Regional Coverage Indicator</b> (single NASA POWER grid cell).</Disclaimer>
    <ErrorBox e={r.error} />
    <div className="grid g6">{!c ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} h={110} />) : <>
      <Kpi icon="sun" label="Mean temperature" value={c.mean_t} decimals={1} unit="°C" sub={`max ${c.mean_tmax.toFixed(1)} · min ${c.mean_tmin.toFixed(1)}`} tag="Regional Coverage Indicator" color="#f06565" />
      <Kpi icon="sun" label="Hot days ≥ 35 °C" value={c.hot_days} decimals={0} unit="/yr" sub="NASA POWER daily Tmax" tag="Observed Data" color="#f5b942" />
      <Kpi icon="water" label="Relative humidity" value={c.rh} decimals={0} unit="%" sub={`wet-bulb ${c.tw_mean.toFixed(1)} °C · depression ${c.tw_depr.toFixed(1)} °C`} tag="Derived Analysis" color="#29c5e8" />
      <Kpi icon="water" label="Precipitation" value={c.precip} decimals={0} unit="mm/yr" sub="mean of complete years" tag="Observed Data" color="#287bff" />
      <Kpi icon="risk" label="Wind (10 m)" value={c.ws} decimals={1} unit="m/s" sub="mean daily" tag="Observed Data" color="#18b99a" />
      <Kpi icon="sun" label="Solar radiation" value={c.solar} decimals={2} unit="kWh/m²/d" sub="all-sky surface" tag="Observed Data" color="#f5b942" /></>}</div>
    <div className="grid" style={{ gridTemplateColumns: "minmax(290px,330px) minmax(0,1fr)" }}>
      <div className="col">
        <Card title="Constraints & priorities" tag="User Assumption"><div className="col">
          <Slider label="Facility IT load" unit="MW" value={inputs.it_load_mw} min={1} max={200} step={0.5} onChange={(v: number) => setInputs({ ...inputs, it_load_mw: v })} />
          <Slider label="Water constraint (scarcity)" unit="0 = ample · 1 = scarce" value={scar} min={0} max={1} step={0.05} onChange={setScar} hint="Raises the weight of water use in the ranking" />
          <label className="check"><input type="checkbox" checked={cap !== null} onChange={e => setCap(e.target.checked ? 1.0 : null)} />Hard WUE cap</label>
          {cap !== null && <Slider label="Maximum WUE" unit="L/kWh" value={cap} min={0.1} max={3} step={0.05} onChange={setCap} hint="Technologies above this are penalised 25 pts" />}
          <div className="hr" /><b className="sm">Technology priorities</b>
          {[["water", "Water saving"], ["energy", "Energy efficiency"], ["climate", "Climate fit"], ["simplicity", "Operational simplicity"]].map(([k, l]) => <div className="field" key={k}><label><span>{l}</span><span className="u">{((pri as any)[k] / psum * 100).toFixed(0)}%</span></label><input type="range" min={0} max={1} step={0.05} value={(pri as any)[k]} style={{ ["--p" as any]: (pri as any)[k] * 100 + "%" }} aria-label={l} onChange={e => setPri({ ...pri, [k]: +e.target.value })} /></div>)}
          <button className="btn sm" onClick={() => { setPri({ water: .35, energy: .30, climate: .20, simplicity: .15 }); setScar(.5); setCap(null); }}><Icon n="reset" s={13} />Reset</button></div></Card>
      </div>
      <div className="col">
        <Card title="Recommended cooling approach" sub={d ? d.configuration : ""} tag={["Reference Benchmark", "Model Estimate"]}>
          {!d ? <Skeleton h={170} /> : <div className="grid g-1-2" style={{ alignItems: "center" }}><div><div className="muted xs">Top-ranked technology</div><div className="big-score" style={{ fontSize: 40 }}>{d.recommended_name}</div><div className="row" style={{ marginTop: 6 }}><span className="chip">PUE <b>{T[0].pue.toFixed(2)}</b></span><span className="chip">WUE <b>{T[0].wue.toFixed(2)} L/kWh</b></span><span className="chip">Score <b>{T[0].composite.toFixed(0)}</b></span></div></div>
            <div className="list">{d.explanation.map((e: string, i: number) => <div className="li" key={i}><span className="ic ic-neu">{i + 1}</span><div>{e}</div></div>)}{d.hybrid_note && <div className="li"><span className="ic ic-pos">+</span><div>{d.hybrid_note}</div></div>}</div></div>}</Card>
        <div className="grid g2">
          <ChartCard title="Technology ranking" sub="Composite score 0–100 (water · energy · climate fit · simplicity)" tag="Model Estimate" h={270}>{!d ? <Skeleton h={250} /> : <BarChart horizontal height={256} labelWidth={96} domain={[0, 100]} fmt={v => v.toFixed(0)} selected={cur?.name} onSelect={row => setSel(T.find((t: any) => t.name === row.label).id)} rows={T.map((t: any) => ({ label: t.name, values: { s: t.composite }, note: `Rank ${t.rank}${t.exceeds_water_cap ? " · exceeds WUE cap" : ""}` }))} keys={[{ id: "s", name: "Composite", color: "#8b7cf6" }]} />}</ChartCard>
          <ChartCard title="Technology comparison radar" sub="Sub-scores 0–100 (higher is better)" tag="Reference Benchmark" h={270}>{!d ? <Skeleton h={250} /> : <Radar height={256} axes={["Water saving", "Energy efficiency", "Climate fit", "Simplicity"]} series={T.map((t: any) => ({ name: t.name, color: TC[t.id], values: [t.water_score, t.energy_score, t.climate_score, t.simplicity_score], fill: t.id === d.recommended }))} />}</ChartCard>
        </div>
        <div className="grid g3">
          <ChartCard title="Water consumption" sub="m³/yr at the selected IT load" tag="Derived Analysis" h={250}>{!d ? <Skeleton h={230} /> : <BarChart height={236} rows={T.map((t: any) => ({ label: t.name.replace("-cooled", "").replace("Evaporative", "Evap."), values: { w: t.water_m3 } }))} keys={[{ id: "w", name: "m³/yr" }]} colors={["#29c5e8"]} fmt={v => compact(v)} />}</ChartCard>
          <ChartCard title="Energy overhead" sub="Estimated PUE (1.0 = no overhead)" tag="Derived Analysis" h={250}>{!d ? <Skeleton h={230} /> : <BarChart height={236} domain={[0, 2]} rows={T.map((t: any) => ({ label: t.name.replace("-cooled", "").replace("Evaporative", "Evap."), values: { p: t.pue }, note: `Range ${t.pue_range[0]}–${t.pue_range[1]} · ${nf(t.annual_mwh)} MWh/yr` }))} keys={[{ id: "p", name: "PUE", color: "#8b7cf6" }]} fmt={v => v.toFixed(2)} />}</ChartCard>
          <ChartCard title="Climate suitability" sub="Fit of each technology to the Hyderabad record" tag="Derived Analysis" h={250}>{!d ? <Skeleton h={230} /> : <div className="grid g2" style={{ gap: 0 }}>{T.map((t: any) => <div key={t.id} style={{ textAlign: "center" }}><Gauge value={t.climate_score} size={110} color={TC[t.id]} /><div className="xs muted">{t.name}</div></div>)}</div>}</ChartCard>
        </div>
        <div className="grid g2">
          <ChartCard title="Seasonal cooling context" sub="Monthly mean dry-bulb, wet-bulb (°C) and wet-bulb depression" tag="Derived Analysis" h={280}>{!c ? <Skeleton h={260} /> : <LineChart height={262} xType="linear" xFmt={x => months[Math.round(x) - 1] || ""} zoomable={false} yFmt={x => x.toFixed(0)} series={[{ id: "t", name: "Dry-bulb", color: "#f06565", area: true, data: c.monthly.map((m: any) => ({ x: m.MO, y: m.T2M })) }, { id: "tw", name: "Wet-bulb", color: "#29c5e8", data: c.monthly.map((m: any) => ({ x: m.MO, y: m.TW })) }, { id: "dp", name: "Wet-bulb depression", color: "#18b99a", dashed: true, data: c.monthly.map((m: any) => ({ x: m.MO, y: m.TW_DEPR })) }]} />}</ChartCard>
          <Card title={cur ? `${cur.name} — details` : "Details"} sub="Click a bar in the ranking to switch" tag="Reference Benchmark">{!cur ? <Skeleton h={240} /> : <div className="col"><div className="row"><span className="chip">Rank <b>#{cur.rank}</b></span><span className="chip">Complexity <b>{cur.complexity}/5</b></span><span className="chip">Capex index <b>{cur.capex_index}/5</b></span><span className="chip">Carbon <b>{nf(cur.carbon_t)} t/yr</b></span></div>
            <div className="grid g2"><div><b className="sm" style={{ color: "#4fe3b5" }}>Advantages</b><ul className="xs" style={{ paddingLeft: 16, color: "#a9bcd2" }}>{cur.advantages.map((a: string) => <li key={a}>{a}</li>)}</ul></div><div><b className="sm" style={{ color: "#ff8f8f" }}>Limitations</b><ul className="xs" style={{ paddingLeft: 16, color: "#a9bcd2" }}>{cur.limitations.map((a: string) => <li key={a}>{a}</li>)}</ul></div></div>
            <div className="xs"><b>Recommended conditions:</b> {cur.recommended_conditions}</div><div className="xs muted">Benchmarks PUE {cur.pue_range.join("–")} · WUE {cur.wue_range.join("–")} L/kWh; site estimate interpolated by climate stress {cur.stress.toFixed(2)}.</div></div>}</Card>
        </div>
        <Card title="Trade-off table" tag="Derived Analysis">{!d ? <Skeleton h={140} /> : <table className="tbl"><thead><tr><th>Technology</th><th className="n">PUE</th><th className="n">WUE (L/kWh)</th><th className="n">Electricity MWh/yr</th><th className="n">Water m³/yr</th><th className="n">Carbon t/yr</th><th className="n">Complexity</th><th className="n">Score</th></tr></thead><tbody>{T.map((t: any) => <tr key={t.id} className={`click ${cur?.id === t.id ? "sel" : ""}`} onClick={() => setSel(t.id)}><td><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 3, background: TC[t.id], marginRight: 8 }} />{t.name}</td><td className="n">{t.pue.toFixed(2)}</td><td className="n">{t.wue.toFixed(2)}</td><td className="n">{nf(t.annual_mwh)}</td><td className="n">{nf(t.water_m3)}</td><td className="n">{nf(t.carbon_t)}</td><td className="n">{t.complexity}/5</td><td className="n"><b>{t.composite.toFixed(0)}</b></td></tr>)}</tbody></table>}</Card>
      </div></div></div>;
}
