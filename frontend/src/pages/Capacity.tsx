import React, { useMemo, useState } from "react";
import { usePost } from "../hooks/useApi";
import { useApp, DEFAULT_WEIGHTS } from "../hooks/store";
import { Card, Slider, Skeleton, ErrorBox, PageHead, Tag, Disclaimer, Icon } from "../components/ui";
import { ChartCard, BarChart, Radar, Heatmap, Donut, Gauge, Treemap } from "../charts";
import { nf, compact, FACTORS, FACTOR_LABEL, FACTOR_COLOR, riskColor } from "../services/format";

const OUT = ["Preliminary favourable", "Insufficient evidence", "Preliminary constrained"];
const OC: Record<string, string> = { "Preliminary favourable": "#20c997", "Insufficient evidence": "#f5b942", "Preliminary constrained": "#f06565" };

export default function Capacity() {
  const { inputs, setInputs, weights, setWeights } = useApp();
  const [pri, setPri] = useState({ water: .3, electricity: .3, land: .2, climate: .2 }); const [sector, setSector] = useState("all");
  const base = useMemo(() => ({ inputs, weights, priorities: pri }), [inputs, weights, pri]);
  const first = usePost<any>("/api/capacity", base, 250);
  const sectors = first.data?.sector_heatmap || [];
  const sec = sectors.find((s: any) => s.id === sector);
  const body = useMemo(() => ({ ...base, region: sec ? { bbox: sec.bbox, name: sec.name + " sector" } : null }), [base, sec]);
  const r = usePost<any>("/api/capacity", body, 250, true); const d = r.data;
  const psum = Object.values(pri).reduce((a, b) => a + b, 0);
  const setP = (k: string) => (v: number) => setPri({ ...pri, [k]: v });
  return <div className="page">
    <PageHead title="Regional Carrying Capacity" sub="A transparent screening of whether the region's land, water, electricity and climate context could plausibly absorb another data centre — with regional context kept separate from verified local capacity.">
      <Tag t="Preliminary Assessment" /></PageHead>
    <Disclaimer>ENVORA does <b>not</b> invent spare water or electricity capacity. Waterbody presence and state/national power statistics are context only; verified allocations and grid headroom are listed below as items to confirm.</Disclaimer>
    <ErrorBox e={r.error} />
    <div className="grid" style={{ gridTemplateColumns: "minmax(290px,330px) minmax(0,1fr)" }}>
      <div className="col">
        <Card title="Default scenario" sub="Medium facility loaded; change anything" tag="User Assumption"><div className="col">
          <Slider label="Facility size (IT load)" unit="MW" value={inputs.it_load_mw} min={1} max={200} step={0.5} onChange={(v: number) => setInputs({ ...inputs, it_load_mw: v })} />
          <Slider label="PUE" unit="ratio" value={inputs.pue} min={1.05} max={2.5} step={0.01} onChange={(v: number) => setInputs({ ...inputs, pue: v })} />
          <Slider label="Water-use assumption (WUE)" unit="L/kWh" value={inputs.wue_l_per_kwh} min={0} max={5} step={0.05} onChange={(v: number) => setInputs({ ...inputs, wue_l_per_kwh: v })} />
          <Slider label="Utilisation" unit="%" value={inputs.utilisation_pct} min={5} max={100} onChange={(v: number) => setInputs({ ...inputs, utilisation_pct: v })} />
          <div className="field"><label>Region</label><select className="inp" value={sector} onChange={e => setSector(e.target.value)} aria-label="Region"><option value="all">Entire Hyderabad tile</option>{sectors.map((s: any) => <option key={s.id} value={s.id}>{s.name} sector</option>)}</select></div></div></Card>
        <Card title="Resource priorities" sub={`Normalised weights (sum ${(psum * 100).toFixed(0)}%)`} tag="User Assumption"><div className="col">
          {[["water", "Water"], ["electricity", "Electricity"], ["land", "Land & terrain"], ["climate", "Climate"]].map(([k, l]) => <div className="field" key={k}><label><span>{l}</span><span className="u">{((pri as any)[k] / psum * 100).toFixed(0)}%</span></label><input type="range" min={0} max={1} step={0.05} value={(pri as any)[k]} style={{ ["--p" as any]: (pri as any)[k] * 100 + "%" }} aria-label={l + " priority"} onChange={e => setP(k)(+e.target.value)} /></div>)}
          <button className="btn sm" onClick={() => setPri({ water: .3, electricity: .3, land: .2, climate: .2 })}><Icon n="reset" s={13} />Reset priorities</button></div></Card>
        <Card title="Land & climate assessment weights" sub="Same configurable model as Site Recommendation" tag="Planning Baseline"><div className="col" style={{ gap: 8 }}>{FACTORS.slice(0, 3).map(f => <div className="field" key={f}><label><span>{FACTOR_LABEL[f]}</span><span className="u">{(weights[f] * 100).toFixed(0)}%</span></label><input type="range" min={0} max={0.6} step={0.01} value={weights[f]} style={{ ["--p" as any]: weights[f] / .6 * 100 + "%" }} aria-label={FACTOR_LABEL[f]} onChange={e => setWeights({ ...weights, [f]: +e.target.value })} /></div>)}<button className="btn sm" onClick={() => setWeights(DEFAULT_WEIGHTS)}>Reset</button></div></Card>
      </div>
      <div className="col">
        <Card title="Overall carrying-capacity screening" sub={d?.region.name + (d ? ` · ${nf(d.region.area_km2)} km²` : "")} tag="Preliminary Assessment">
          {!d ? <Skeleton h={190} /> : <div className="grid" style={{ gridTemplateColumns: "190px 1fr", alignItems: "center" }}><Gauge value={d.overall_score} label="Headroom index" color={OC[d.outcome]} size={180} />
            <div className="col"><div className="row">{OUT.map(o => <span key={o} className="chip" style={{ borderColor: o === d.outcome ? OC[o] : undefined, background: o === d.outcome ? OC[o] + "26" : undefined, color: o === d.outcome ? "#fff" : "#6f87a3", fontWeight: o === d.outcome ? 700 : 400 }}>{o === d.outcome && <Icon n="check" s={13} c={OC[o]} />}{o}</span>)}</div>
              <div style={{ fontSize: 14, color: "#c8d7ea" }}>{d.outcome_reason}</div>
              <div className="xs muted">Demand tested: {nf(d.demand.electricity_mwh)} MWh/yr · {nf(d.demand.water_m3)} m³/yr · peak {d.demand.peak_mw.toFixed(1)} MW · ≈ {nf(d.demand.households)} households' water.</div></div></div>}</Card>
        <div className="grid g4">{!d ? [0, 1, 2, 3].map(i => <Skeleton key={i} h={118} />) : d.categories.map((c: any) => <Card key={c.id} title={c.name}><div className="row" style={{ alignItems: "baseline" }}><b style={{ fontSize: 30, color: riskColor(c.pressure) }}>{c.score.toFixed(0)}</b><span className="xs muted">headroom / 100</span></div><div className="meter"><i style={{ width: c.score + "%", background: riskColor(c.pressure) }} /></div><div className="xs" style={{ marginTop: 6, color: riskColor(c.pressure) }}>{c.class} · weight {(c.weight * 100).toFixed(0)}%</div></Card>)}</div>
        <div className="grid g2">
          <ChartCard title="Multi-factor radar" sub="Headroom index per resource (higher = more headroom)" tag="Derived Analysis" h={290}>{!d ? <Skeleton h={270} /> : <Radar height={280} axes={d.categories.map((c: any) => c.name)} series={[{ name: "Headroom", color: "#18b99a", values: d.categories.map((c: any) => c.score) }, { name: "Pressure", color: "#f06565", values: d.categories.map((c: any) => c.pressure), fill: false, dashed: true }]} />}</ChartCard>
          <ChartCard title="Resource-demand comparison" sub="Facility demand relative to regional context (%)" tag="Derived Analysis" h={290}>{!d ? <Skeleton h={270} /> : <BarChart horizontal height={280} labelWidth={190} fmt={v => v.toFixed(2) + "%"} rows={[{ label: "Water vs state D&I groundwater use", values: { v: d.water.share_of_di_extraction_pct } }, { label: "Electricity vs state requirement", values: { v: d.electricity.req_share_pct } }, { label: "Peak MW vs listed capacity", values: { v: d.electricity.cap_share_pct } }]} keys={[{ id: "v", name: "Share", color: "#29c5e8" }]} />}</ChartCard>
        </div>
        <div className="grid g2">
          <ChartCard title="Water indicators" sub="Pressure 0–100 (lower is better)" tag={["Observed Data", "Derived Analysis"]} h={250}>{!d ? <Skeleton h={230} /> : <><BarChart horizontal height={170} labelWidth={130} domain={[0, 100]} fmt={v => v.toFixed(0)} rows={[{ label: "Groundwater stage", values: { v: d.water.gw_pressure }, note: `Hyderabad district ${d.water.gw_stage_pct}% (CGWB)` }, { label: "Demand share", values: { v: d.water.demand_pressure } }, { label: "Surface-water scarcity", values: { v: d.water.surface_pressure }, note: `${nf(d.water.waterbody_ha)} ha mapped (${d.water.waterbody_pct.toFixed(2)}%)` }]} keys={[{ id: "v", name: "Pressure", color: "#29c5e8" }]} /><div className="xs muted">Mapped waterbodies are context, not supply.</div></>}</ChartCard>
          <ChartCard title="Electricity indicators" sub="Pressure 0–100 (lower is better)" tag={["Observed Data", "Derived Analysis"]} h={250}>{!d ? <Skeleton h={230} /> : <><BarChart horizontal height={170} labelWidth={130} domain={[0, 100]} fmt={v => v.toFixed(0)} rows={[{ label: "Energy not supplied", values: { v: d.electricity.ens_pressure }, note: `${d.electricity.ens_pct.toFixed(3)}% (CEA)` }, { label: "Requirement share", values: { v: d.electricity.share_pressure } }, { label: "Capacity share", values: { v: d.electricity.cap_pressure }, note: `${nf(d.electricity.telangana_capacity_mw)} MW listed` }]} keys={[{ id: "v", name: "Pressure", color: "#8b7cf6" }]} /><div className="xs muted">State statistics do not confirm local grid headroom.</div></>}</ChartCard>
          
        </div>
        <div className="grid g2">
          <ChartCard title="Environmental pressure distribution" sub="Weighted contribution to overall pressure" tag="Derived Analysis" h={250}>{!d ? <Skeleton h={230} /> : <Donut height={230} rings={[{ name: "Pressure share", items: d.categories.map((c: any, i: number) => ({ label: c.name, value: c.pressure * c.weight, color: ["#29c5e8", "#8b7cf6", "#18b99a", "#f5b942"][i] })) }]} center={{ top: d.overall_pressure.toFixed(0), bottom: "pressure" }} fmt={v => v.toFixed(1)} />}</ChartCard>
          <ChartCard title="Regional pressure heatmap" sub="3×3 analysis sectors × resource pressure (0–100)" tag="Derived Analysis" h={330}>{!d ? <Skeleton h={310} /> : <Heatmap rows={d.sector_heatmap.map((s: any) => s.name)} cols={["Water", "Power", "Land", "Clim.", "All"]} values={d.sector_heatmap.map((s: any) => [s.water, s.electricity, s.land, s.climate, s.overall])} cellH={30} labelW={150} onCell={(i) => setSector(d.sector_heatmap[i].id)} />}</ChartCard>
        </div>
          <ChartCard title="Land-cover composition of the region" sub={`${d ? d.land.buildable_pct.toFixed(1) : ""}% buildable (open/crop/built, slope-screened)`} tag="Observed Data" h={330}>{!d ? <Skeleton h={310} /> : <Treemap height={310} data={Object.entries(d.land.composition).map(([k, v]: any) => ({ name: k, value: v, color: d.land.colors[k] }))} fmt={v => v.toFixed(1) + "%"} />}</ChartCard>
        <Card title="Supporting evidence" tag="Observed Data"><table className="tbl"><tbody>{!d ? null : d.evidence.map((e: any, i: number) => <tr key={i}><td style={{ width: 90 }} className="muted xs">{e.cat}</td><td>{e.item}<div className="xs muted">{e.source}</div></td><td style={{ width: 120 }}><Tag t={e.label} /></td></tr>)}</tbody></table>{!d && <Skeleton h={200} />}</Card>
        <div className="grid g2">
          <Card title="Verification items" sub="What would turn this screening into evidence" tag="Preliminary Assessment">{!d ? <Skeleton h={120} /> : <div className="list">{d.verification.map((v: string) => <div className="li" key={v}><span className="ic ic-neu">?</span><div>{v}</div></div>)}</div>}</Card>
            <Card title="Scoring framework" tag="Derived Analysis">{!d ? <Skeleton h={80} /> : <div className="xs" style={{ color: "#a9bcd2" }}>{d.method}</div>}</Card></div>
      </div></div></div>;
}
