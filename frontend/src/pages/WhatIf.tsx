import React, { useMemo, useState } from "react";
import { usePost, useGet } from "../hooks/useApi";
import { useApp, DEFAULT_INPUTS } from "../hooks/store";
import { Card, Kpi, Slider, Skeleton, ErrorBox, PageHead, Tag, Seg, Disclaimer, Icon } from "../components/ui";
import { ChartCard, LineChart, BarChart, Donut, Sankey, Waterfall } from "../charts";
import { nf, compact } from "../services/format";

export default function WhatIf() {
  const { inputs, setInputs } = useApp(); const defs = useGet<any>("/api/whatif/defaults");
  const [ramp, setRamp] = useState(2); const [decarb, setDecarb] = useState(0); const [cool, setCool] = useState("Water-cooled"); const [efId, setEfId] = useState("illustrative"); const [open, setOpen] = useState(false);
  const r = usePost<any>("/api/whatif", { inputs, ramp_years: ramp, decarb_pct: decarb }, 120); const d = r.data; const res = d?.result;
  const set = (k: string) => (v: number) => setInputs({ ...inputs, [k]: v });
  const presets = defs.data?.presets.presets || [];
  const tg = defs.data?.derived_factors.telangana, ind = defs.data?.derived_factors.india;
  const efOpts = useMemo(() => [
    ...(defs.data?.carbon.factor_options || []).map((o: any) => ({ id: o.id, name: o.name, v: o.kg_per_kwh, tag: "Planning Baseline" })),
    ...(tg ? [{ id: "tg", name: `CEA-listed Telangana fleet FY ${tg.financial_year}`, v: +tg.t_per_mwh.toFixed(3), tag: "Derived Analysis" }, { id: "in", name: `CEA-listed India fleet FY ${ind.financial_year}`, v: +ind.t_per_mwh.toFixed(3), tag: "Derived Analysis" }] : [])], [defs.data]);
  const wueOpts = defs.data?.water.cooling_wue_options_l_per_kwh || {};
  const yrs = d?.timeline.map((t: any) => t.year) || [];
  const units = { e: "MWh", w: "m³", c: "t CO₂" };
  const pb = d?.percent_of_baseline;
  return <div className="page">
    <PageHead title="What-If Simulator" sub="Change any assumption and every KPI and chart recalculates immediately using explicit, reproducible formulas.">
      <Tag t="Illustrative Scenario" /><button className="btn" onClick={() => { setInputs(DEFAULT_INPUTS); setRamp(2); setDecarb(0); setCool("Water-cooled"); setEfId("illustrative"); }}><Icon n="reset" s={14} />Reset to medium baseline</button></PageHead>
    <Disclaimer info>The default scenario uses the Planning Baseline in <code>data/reference/data_center_baseline.json</code>: 20 MW · PUE 1.35 · 85 % · 8,760 h · WUE 1.2 L/kWh · 0.70 kg CO₂/kWh. These are illustrative inputs, not measured ENVORA values. Outputs below are <b>calculated estimates</b> from the assumptions you see.</Disclaimer>
    <ErrorBox e={r.error} />
    <div className="grid" style={{ gridTemplateColumns: "minmax(300px,350px) minmax(0,1fr)" }}>
      <div className="col">
        <Card title="Scenario presets" tag="Illustrative Scenario"><div className="seg" style={{ width: "100%" }}>{presets.map((p: any) => <button key={p.id} className={Math.abs(inputs.it_load_mw - p.it_load_mw) < 1e-9 ? "on" : ""} style={{ flex: 1 }} onClick={() => setInputs({ ...inputs, it_load_mw: p.it_load_mw, pue: p.pue, utilisation_pct: p.utilisation_pct, wue_l_per_kwh: p.wue_l_per_kwh })}>{p.it_load_mw} MW<br /><span className="xs">{p.name.split(" ")[0]}</span></button>)}</div></Card>
        <Card title="Infrastructure assumptions" tag="User Assumption"><div className="col">
          <Slider label="IT load" unit="MW" value={inputs.it_load_mw} min={0.5} max={200} step={0.5} onChange={set("it_load_mw")} />
          <Slider label="Power Usage Effectiveness (PUE)" unit="ratio" value={inputs.pue} min={1.05} max={2.5} step={0.01} onChange={set("pue")} />
          <Slider label="Utilisation" unit="%" value={inputs.utilisation_pct} min={5} max={100} onChange={set("utilisation_pct")} />
          <Slider label="Annual operating hours" unit="h/yr" value={inputs.operating_hours_per_year} min={1000} max={8760} step={10} onChange={set("operating_hours_per_year")} />
          <Slider label="Scenario duration" unit="years" value={inputs.assessment_years} min={1} max={30} onChange={set("assessment_years")} /></div></Card>
        <Card title="Cooling & water" tag="User Assumption"><div className="col">
          <div className="field"><label>Cooling technology → WUE</label><select className="inp" value={cool} aria-label="Cooling technology" onChange={e => { setCool(e.target.value); set("wue_l_per_kwh")(wueOpts[e.target.value]); }}>{Object.keys(wueOpts).map(k => <option key={k}>{k}</option>)}</select><div className="xs muted">Reference Benchmark WUE for the selected technology (editable below)</div></div>
          <Slider label="Water Usage Effectiveness (WUE)" unit="L/kWh" value={inputs.wue_l_per_kwh} min={0} max={5} step={0.05} onChange={set("wue_l_per_kwh")} /></div></Card>
        <Card title="Carbon" tag="User Assumption"><div className="col">
          <div className="field"><label>Emissions factor source</label><select className="inp" value={efId} aria-label="Emissions factor source" onChange={e => { setEfId(e.target.value); const o = efOpts.find((x: any) => x.id === e.target.value); if (o) set("emission_factor_kg_per_kwh")(o.v); }}>{efOpts.map((o: any) => <option key={o.id} value={o.id}>{o.name} — {o.v} kg/kWh</option>)}</select>
            <div className="xs muted">Derived options are fleet-average stack intensities of CEA-listed units (not the full grid factor).</div></div>
          <Slider label="Emissions factor" unit="kg CO₂/kWh" value={inputs.emission_factor_kg_per_kwh} min={0} max={1.5} step={0.01} onChange={set("emission_factor_kg_per_kwh")} />
          <Slider label="Grid decarbonisation" unit="%/yr" value={decarb} min={0} max={10} step={0.5} onChange={setDecarb} hint="Linear reduction of the factor per year (timeline only)" />
          <Slider label="Ramp-up period" unit="years" value={ramp} min={0} max={6} onChange={setRamp} hint="Years to reach full utilisation (timeline only)" /></div></Card>
      </div>
      <div className="col">
        <div className="grid g3">
          {!res ? [0, 1, 2].map(i => <Skeleton key={i} h={130} />) : <>
            <Kpi icon="bolt" label="Annual electricity demand" value={res.electricity_mwh} unit="MWh" decimals={0} tag="Derived Analysis" sub={`${pb.electricity_pct.toFixed(2)}% of Telangana requirement`} color="#8b7cf6" />
            <Kpi icon="water" label="Annual water demand" value={res.water_m3} unit="m³" decimals={0} tag="Derived Analysis" sub={`≈ ${nf(res.household_equivalents)} households · ${pb.water_pct.toFixed(3)}% of state D&I groundwater use`} color="#29c5e8" />
            <Kpi icon="co2" label="Annual carbon emissions" value={res.carbon_t} unit="t CO₂" decimals={0} tag="Derived Analysis" sub={`${pb.carbon_pct.toFixed(2)}% of CEA-listed Telangana fleet`} color="#f06565" /></>}</div>
        <div className="grid g3">{!res ? [0, 1, 2].map(i => <Skeleton key={i} h={70} />) : [["IT load", `${res.inputs.it_load_mw} MW`, "User Assumption"], ["Average facility draw", `${res.avg_facility_mw.toFixed(1)} MW (peak ${res.peak_facility_mw.toFixed(1)} MW)`, "Derived Analysis"], ["Overhead energy (PUE−1)", `${nf(res.overhead_mwh)} MWh`, "Derived Analysis"]].map(([l, v, t]: any) => <div className="card" key={l} style={{ padding: "10px 14px" }}><div className="xs muted">{l}</div><b style={{ fontSize: 16 }}>{v}</b> <Tag t={t} /></div>)}</div>
        <Card title="Formulas & worked calculation" sub="Every output is reproducible from the displayed assumptions" tag="Derived Analysis">
          {!d ? <Skeleton h={150} /> : <div className="col">{d.result.formulas.map((f: any) => <div key={f.name}><b className="sm">{f.name}</b><div className="formula">{f.formula}</div><div className="formula" style={{ marginTop: 4, color: "#9be3c8" }}>{f.worked}</div></div>)}
            <button className="btn sm" onClick={() => setOpen(!open)}><Icon n="info" s={13} />Note on the brief's reference figure</button>
            {open && <div className="disclaimer info">The brief quotes 200,772 MWh for 20 MW × 1.35 × 8,760 h × 85 %. Evaluating that product exactly gives <b>201,042 MWh</b> (27 MW × 8,760 h = 236,520 MWh; × 0.85 = 201,042). ENVORA uses the exact arithmetic, so water is 241,250 m³ and carbon 140,729 t (not 240,926 m³ / 140,540 t). Small and large presets scale identically (100,521 and 402,084 MWh).</div>}</div>}</Card>
        <div className="grid g2">
          <ChartCard title="Annual electricity consumption" sub={`Ramp-up ${ramp} yr · cumulative on right axis`} tag="Derived Analysis" h={280}>
            {!d ? <Skeleton h={260} /> : <LineChart height={262} xType="linear" xFmt={v => "Y" + v} yFmt={v => compact(v)} zoomable={false} yRightLabel="GWh cumulative"
              series={[{ id: "a", name: "Annual MWh", color: "#8b7cf6", area: true, step: false, data: d.timeline.map((t: any) => ({ x: t.year, y: t.electricity_mwh })) }, { id: "c", name: "Cumulative GWh", color: "#29c5e8", axis: "r", dashed: true, data: d.timeline.map((t: any) => ({ x: t.year, y: t.cum_electricity_mwh / 1000 })) }]} />}</ChartCard>
          <ChartCard title="Water consumption" sub="Annual (area) and cumulative (m³)" tag="Derived Analysis" h={280}>
            {!d ? <Skeleton h={260} /> : <LineChart height={262} xType="linear" xFmt={v => "Y" + v} yFmt={v => compact(v)} zoomable={false}
              series={[{ id: "w", name: "Annual m³", color: "#29c5e8", area: true, data: d.timeline.map((t: any) => ({ x: t.year, y: t.water_m3 })) }, { id: "cw", name: "Cumulative m³", color: "#287bff", dashed: true, data: d.timeline.map((t: any) => ({ x: t.year, y: t.cum_water_m3 })) }]} />}</ChartCard>
        </div>
        <div className="grid g3">
          <ChartCard title="Carbon emissions comparison" sub="Small / medium / large with your assumptions" tag="Illustrative Scenario" h={250}>
            {!d ? <Skeleton h={230} /> : <BarChart height={236} rows={[...d.comparison.map((c: any) => ({ label: c.name.split(" ")[0], values: { c: c.carbon_t } })), { label: "Your input", values: { c: res.carbon_t } }]} keys={[{ id: "c", name: "t CO₂/yr", color: "#f06565" }]} fmt={v => compact(v)} />}</ChartCard>
          <ChartCard title="Baseline vs proposed — electricity" sub="Share of Telangana annualised requirement" tag="Derived Analysis" h={250}>
            {!d ? <Skeleton h={230} /> : <Donut height={230} rings={[{ name: "Electricity", items: [{ label: "Existing Telangana requirement", value: 100 - pb.electricity_pct, color: "#287bff" }, { label: "Proposed facility", value: pb.electricity_pct, color: "#f5b942" }] }, { name: "Facility split", items: [{ label: "IT equipment", value: res.it_electricity_mwh, color: "#29c5e8" }, { label: "Cooling & overhead", value: res.overhead_mwh, color: "#8b7cf6" }] }]} center={{ top: pb.electricity_pct.toFixed(2) + "%", bottom: "of state" }} fmt={v => v.toFixed(2)} />}</ChartCard>
          <ChartCard title="Scenario comparison — water (m³)" sub="Resource impact by facility size" tag="Illustrative Scenario" h={250}>
            {!d ? <Skeleton h={230} /> : <BarChart height={236} rows={[...d.comparison.map((c: any) => ({ label: c.name.split(" ")[0], values: { w: c.water_m3, e: c.electricity_mwh } })), { label: "Your input", values: { w: res.water_m3, e: res.electricity_mwh } }]} keys={[{ id: "w", name: "Water m³", color: "#29c5e8" }, { id: "e", name: "Electricity MWh", color: "#8b7cf6" }]} fmt={v => compact(v)} showValues={false} />}</ChartCard>
        </div>
        <div className="grid g2">
          <ChartCard title="Sensitivity analysis" sub="Change in annual output for ±20 % in each assumption" tag="Derived Analysis" h={300}>
            {!d ? <Skeleton h={280} /> : <BarChart horizontal height={290} labelWidth={118} diverging fmt={v => v.toFixed(0) + "%"} showValues={false} domain={[-25, 25]}
              rows={d.sensitivity.map((s: any) => ({ label: s.parameter, values: { lo: s.electricity[0], hi: s.electricity[1] }, note: `Water ${s.water[0].toFixed(0)}…${s.water[1].toFixed(0)}% · Carbon ${s.carbon[0].toFixed(0)}…${s.carbon[1].toFixed(0)}%` }))}
              keys={[{ id: "lo", name: "−20 %" }, { id: "hi", name: "+20 %" }]} />}</ChartCard>
          <ChartCard title="Resource flow" sub="IT energy + overhead → electricity → water and carbon" tag="Derived Analysis" h={300}>
            {!d ? <Skeleton h={280} /> : <Sankey height={280} fmt={v => compact(v)} nodes={[{ id: "it", name: "IT load MWh", color: "#29c5e8" }, { id: "oh", name: "Cooling & overhead MWh", color: "#8b7cf6" }, { id: "el", name: "Facility electricity MWh", color: "#287bff" }, { id: "wa", name: "Water m³ (÷10)", color: "#18b99a" }, { id: "co", name: "Carbon t CO₂", color: "#f06565" }]}
              links={[{ source: "it", target: "el", value: res.it_electricity_mwh }, { source: "oh", target: "el", value: res.overhead_mwh }, { source: "el", target: "co", value: res.carbon_t }, { source: "el", target: "wa", value: res.water_m3 / 10 }]} />}</ChartCard>
        </div>
        <ChartCard title="Electricity build-up (waterfall)" sub="IT consumption → overhead → facility total (MWh)" tag="Derived Analysis" h={240}>
          {!d ? <Skeleton h={220} /> : <Waterfall height={225} fmt={v => compact(v)} steps={[{ label: "IT equipment", value: res.it_electricity_mwh }, { label: "Cooling/overhead", value: res.overhead_mwh, color: "#8b7cf6" }, { label: "Facility total", value: res.electricity_mwh, total: true }]} />}</ChartCard>
      </div></div></div>;
}
