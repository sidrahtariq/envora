import React, { useMemo, useState } from "react";
import { useGet } from "../hooks/useApi";
import { useApp } from "../hooks/store";
import { Card, Kpi, Skeleton, ErrorBox, PageHead, Tag, Seg, Disclaimer, classPill, Icon } from "../components/ui";
import { ChartCard, LineChart, BarChart, Donut, Radar, Treemap, Gauge } from "../charts";
import MapView, { BASEMAPS } from "../maps/GeoMap";
import { layerUrl } from "../services/api";
import { nf, compact, FACTORS, FACTOR_LABEL, FACTOR_COLOR, scoreColor, riskColor } from "../services/format";
import { MapLayerPanel, SuitLegend } from "../maps/panels";

export default function Overview() {
  const { weights, nav } = useApp(); const o = useGet<any>("/api/overview"); const d = o.data;
  const [layers, setLayers] = useState<Record<string, boolean>>({ suitability: true, landcover: false, elevation: false, risk: false, water: true });
  const [op, setOp] = useState(0.7); const [bm, setBm] = useState("dark"); const [sel, setSel] = useState<any>(null);
  const wq = "w=" + FACTORS.map(f => weights[f]).join(",");
  const images = [
    { id: "elevation", url: layerUrl("elevation"), bounds: [78, 17, 79, 18] as any, opacity: .9, visible: layers.elevation },
    { id: "landcover", url: layerUrl("landcover"), bounds: [78, 17, 79, 18] as any, opacity: .85, visible: layers.landcover },
    { id: "risk", url: layerUrl("risk"), bounds: [78, 17, 79, 18] as any, opacity: op, visible: layers.risk },
    { id: "suit", url: layerUrl("suitability", wq), bounds: [78, 17, 79, 18] as any, opacity: op, visible: layers.suitability },
  ];
  if (o.error) return <div className="page"><ErrorBox e={o.error} /></div>;
  const monthly = d?.electricity.monthly || [];
  const mname = (s: string) => { const [y, m] = s.split("-"); return new Date(+y, +m - 1).toLocaleString("en", { month: "short" }) + " " + y.slice(2); };
  const tg = d?.carbon.telangana || [];
  const gw = (d?.groundwater.evidence || []);
  const gwRows = ["2022-23", "2023-24"].map(y => { const e = gw.find((x: any) => x.report_year === y && x.indicator.startsWith("Annual groundwater extraction")); const m = e?.statement.match(/(\d+) MCM/); return { y, v: m ? +m[1] : null }; });
  const clim = d?.climate.monthly || [];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const sc = d?.scenario;
  return <div className="page">
    <PageHead title="Hyderabad study area — environmental condition" sub="Every number on this page is generated from the supplied cleaned datasets, documented calculations or labelled planning baselines. Hover a tag to see what kind of data it is.">
      <span className="chip"><Icon n="check" s={14} c="#20c997" /> Preliminary site-screening guidance — not statutory approval</span></PageHead>
    <div className="grid g6">
      {!d ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} h={118} />) : <>
        <Kpi icon="db" label="Integrated source records" value={d.kpis.total_records} sub="4 record-level datasets" tag="Observed Data" color="#29c5e8" />
        <Kpi icon="water" label="Waterbody features" value={d.kpis.waterbodies} sub={`${compact(d.kpis.waterbody_area_ha)} ha mapped`} tag="Observed Data" color="#287bff" />
        <Kpi icon="bolt" label="CEA electricity records" value={d.kpis.cea_electricity} sub="Monthly + cumulative-YTD" tag="Observed Data" color="#8b7cf6" />
        <Kpi icon="co2" label="Carbon plant/unit records" value={d.kpis.carbon_units} sub="FY 2017-18 → 2025-26" tag="Observed Data" color="#f06565" />
        <Kpi icon="sun" label="Climate observation days" value={d.kpis.climate_days} sub={`${d.kpis.climate_range[0].slice(0, 4)}–${d.kpis.climate_range[1].slice(0, 4)}`} tag="Regional Coverage Indicator" color="#f5b942" />
        <Kpi icon="map" label="Geographic coverage" raw={<span style={{ fontSize: 20 }}>Hyderabad 1°×1° tile</span>} sub="78–79°E, 17–18°N · 160,000 grid cells · Telangana waterbodies" tag="Observed Data" color="#18b99a" /></>}
    </div>
    <div className="grid g-3-1">
      <Card flat title="Regional environmental intelligence map" sub="Suitability heatmap computed from SRTM, WorldCover and waterbody geometry" tag={["Derived Analysis"]} style={{ minHeight: 560 }}>
        <div style={{ height: 500, position: "relative" }}>
          <MapView center={[78.5, 17.5]} zoom={8.55} images={images as any} showWater={layers.water} basemap={bm}
            markers={(d?.site_ranking || []).map((c: any) => ({ id: "c" + c.rank, lon: c.lon, lat: c.lat, label: String(c.rank), color: scoreColor(c.score), selected: sel?.rank === c.rank }))}
            onMarker={m => setSel(d.site_ranking.find((c: any) => "c" + c.rank === m.id))}
            hoverInfo={(lo, la, wb) => <div><b>{la.toFixed(4)}°N, {lo.toFixed(4)}°E</b>{wb && <div>Waterbody {wb.name || "(unnamed)"} · {nf(wb.area_ha, 1)} ha · {wb.type}</div>}</div>}>
            <MapLayerPanel layers={layers} setLayers={setLayers} opacity={op} setOpacity={setOp} basemap={bm} setBasemap={setBm}
              items={[["suitability", "Suitability heatmap"], ["risk", "Environmental risk"], ["landcover", "Land cover (WorldCover)"], ["elevation", "Elevation / hillshade"], ["water", "Waterbodies (48,192 polygons)"]]} />
            <SuitLegend />
            {sel && <div className="map-panel" style={{ right: 56, top: 12, width: 230 }}><b>Ranked window #{sel.rank}</b><div className="muted xs">Hypothetical screening area</div><div className="big-score" style={{ fontSize: 34, margin: "4px 0" }}>{sel.score.toFixed(1)}</div>{classPill(sel.cls)}<div className="xs muted" style={{ marginTop: 6 }}>{sel.lat.toFixed(4)}°N, {sel.lon.toFixed(4)}°E</div><button className="btn sm primary" style={{ marginTop: 8, width: "100%" }} onClick={() => nav("/site")}>Open in Site Recommendation</button></div>}
          </MapView></div></Card>
      <div className="col">
        <ChartCard title="Suitability distribution" sub="Share of the 400×400 grid by class" tag="Derived Analysis" h={170}>
          {d ? <Donut height={170} rings={[{ name: "Grid share", items: [{ label: "High (≥65)", value: d.class_share.High, color: "#20c997" }, { label: "Moderate (45–65)", value: d.class_share.Moderate, color: "#f5b942" }, { label: "Low (<45)", value: d.class_share.Low, color: "#f06565" }] }]} center={{ top: d.class_share.High.toFixed(0) + "%", bottom: "high" }} fmt={v => v.toFixed(1)} unit="%" /> : <Skeleton h={170} />}</ChartCard>
        <Card title="Resource availability indicators" sub="Mean factor score across the study area (0–100)" tag="Derived Analysis">
          {d ? <div className="list">{FACTORS.map(f => <div key={f}><div className="row" style={{ justifyContent: "space-between", fontSize: 12.5 }}><span>{FACTOR_LABEL[f]}</span><b>{d.factor_means[f].toFixed(0)}</b></div><div className="meter"><i style={{ width: d.factor_means[f] + "%", background: FACTOR_COLOR[f] }} /></div></div>)}</div> : <Skeleton h={190} />}</Card>
      </div></div>

    <div className="grid g3">
      <ChartCard title="Telangana electricity requirement vs supplied" sub="CEA Power Supply Position · monthly records only (MU)" tag="Observed Data" h={260}>
        {d ? <><BarChart height={220} rows={monthly.map((m: any) => ({ label: mname(m.report_month), values: { req: m.energy_requirement_mu, sup: m.energy_supplied_mu }, note: `Not supplied: ${m.energy_not_supplied_mu} MU (${m.energy_not_supplied_pct}%)` }))} keys={[{ id: "req", name: "Requirement", color: "#287bff" }, { id: "sup", name: "Supplied", color: "#29c5e8" }]} fmt={v => nf(v)} showValues={false} domain={[0, 9000]} yLabel="MU" /></> : <Skeleton h={220} />}</ChartCard>
      <ChartCard title="Carbon: CEA-listed Telangana generating fleet" sub="Derived stack intensity (t CO₂/MWh) and emissions (Mt) by financial year" tag="Derived Analysis" h={260}>
        {d ? <LineChart height={240} xType="linear" xFmt={v => String(v)} series={[
          { id: "int", name: "Intensity (t/MWh)", color: "#f06565", area: true, axis: "l", points: true, data: tg.map((r: any, i: number) => ({ x: 2017 + i, y: r.t_per_mwh })) },
          { id: "em", name: "Emissions (Mt CO₂)", color: "#29c5e8", axis: "r", data: tg.map((r: any, i: number) => ({ x: 2017 + i, y: r.emis_t / 1e6 })) }]} yFmt={v => v.toFixed(2)} yRightLabel="Mt CO₂" zoomable={false} /> : <Skeleton h={240} />}</ChartCard>
      <ChartCard title="Groundwater evidence context" sub="CGWB Year Books — annual extraction (MCM) quoted from report text" tag="Observed Data" h={260}>
        {d ? <><BarChart height={150} horizontal labelWidth={70} rows={[{ label: "2022-23", values: { v: gwRows[0].v || 0 } }, { label: "2023-24", values: { v: gwRows[1].v || 0 } }, { label: "2024-25 (stage %)", values: { v: 0 } }].slice(0, 2)} keys={[{ id: "v", name: "Extraction MCM", color: "#18b99a" }]} fmt={v => nf(v) + " MCM"} />
          <div className="list" style={{ marginTop: 6 }}>{gw.filter((e: any) => e.indicator.includes("stage") || e.indicator.includes("State stage")).slice(0, 3).map((e: any, i: number) => <div key={i} className="li"><span className="ic ic-neg">%</span><div>{e.statement}<div className="xs muted">{e.report_year} · PDF p.{e.pdf_page}</div></div></div>)}</div></> : <Skeleton h={220} />}</ChartCard>
    </div>
    <div className="grid g3">
      <ChartCard title="Climate seasonality — Hyderabad" sub="NASA POWER monthly mean T (°C) and precipitation (mm)" tag="Regional Coverage Indicator" h={260}>
        {d ? <LineChart height={240} xType="linear" xFmt={v => months[Math.round(v) - 1] || ""} zoomable={false} series={[
          { id: "tmax", name: "Mean max °C", color: "#f5b942", data: clim.map((m: any) => ({ x: m.MO, y: m.T2M_MAX })) },
          { id: "t", name: "Mean °C", color: "#f06565", area: true, data: clim.map((m: any) => ({ x: m.MO, y: m.T2M })) },
          { id: "p", name: "Rain mm/month", color: "#29c5e8", axis: "r", step: false, data: clim.map((m: any) => ({ x: m.MO, y: m.PRECIP_MM })) }]} yFmt={v => v.toFixed(0)} yRightLabel="mm" /> : <Skeleton h={240} />}</ChartCard>
      <ChartCard title="Land-cover distribution" sub="ESA WorldCover 2021 · share of the study tile (%)" tag="Observed Data" h={260}>
        {d ? <Treemap height={240} data={d.land_cover.map((l: any) => ({ name: l.name, value: l.pct, color: l.color }))} fmt={v => v.toFixed(1) + "%"} /> : <Skeleton h={240} />}</ChartCard>
      <ChartCard title="Environmental risk assessment" sub="Screening score 0–100 per indicator (single-cell climate record)" tag="Derived Analysis" h={260}>
        {d ? <><div className="row" style={{ marginBottom: 6 }}><b style={{ fontSize: 15 }}>Overall: <span style={{ color: riskColor(d.risk.score) }}>{d.risk.overall}</span></b></div>
          <BarChart height={200} horizontal labelWidth={150} domain={[0, 100]} rows={d.risk.indicators.map((i: any) => ({ label: i.label.replace(" per year", ""), values: { s: i.score }, note: `${i.value.toFixed(1)} ${i.unit} · ${i.class}` }))} keys={[{ id: "s", name: "Risk score", color: "#f5b942" }]} fmt={v => v.toFixed(0)} /></> : <Skeleton h={240} />}</ChartCard>
    </div>
    <div className="grid g-1-1-2">
      <Card title="Site suitability ranking" sub="Top screening windows for a 15 ha footprint" tag="Preliminary Assessment">
        {d ? <table className="tbl"><thead><tr><th>#</th><th>Location</th><th className="n">Score</th><th>Class</th></tr></thead><tbody>{d.site_ranking.map((c: any) => <tr key={c.rank} className="click" onClick={() => setSel(c)}><td>{c.rank}</td><td>{c.lat.toFixed(3)}°N {c.lon.toFixed(3)}°E</td><td className="n"><b>{c.score.toFixed(1)}</b></td><td>{classPill(c.cls)}</td></tr>)}</tbody></table> : <Skeleton h={200} />}</Card>
      <ChartCard title="Cooling technology comparison" sub={d ? `Best fit for Hyderabad climate: ${d.cooling_best}` : ""} tag="Reference Benchmark" h={210}>
        {d ? <BarChart height={200} horizontal labelWidth={96} domain={[0, 100]} rows={d.cooling.map((c: any) => ({ label: c.name, values: { s: c.composite }, note: `PUE ${c.pue.toFixed(2)} · WUE ${c.wue.toFixed(2)} L/kWh` }))} keys={[{ id: "s", name: "Composite", color: "#8b7cf6" }]} fmt={v => v.toFixed(0)} /> : <Skeleton h={200} />}</ChartCard>
      <div className="grid g2">
        <Card title="Scenario impact summary" sub="Medium facility — 20 MW IT" tag="Illustrative Scenario">
          {sc ? <div className="list"><div className="li"><span className="ic ic-neu"><Icon n="bolt" s={12} /></span><div><b>{nf(sc.result.electricity_mwh)} MWh</b>/yr electricity</div></div><div className="li"><span className="ic ic-neu"><Icon n="water" s={12} /></span><div><b>{nf(sc.result.water_m3)} m³</b>/yr water</div></div><div className="li"><span className="ic ic-neu"><Icon n="co2" s={12} /></span><div><b>{nf(sc.result.carbon_t)} t CO₂</b>/yr</div></div><button className="btn sm" onClick={() => nav("/whatif")}>Open simulator</button></div> : <Skeleton h={150} />}</Card>
        <ChartCard title="Regional resource assessment" sub={d ? `Screening outcome: ${d.capacity.outcome}` : ""} tag="Preliminary Assessment" h={190}>
          {d ? <Radar height={190} axes={d.capacity.categories.map((c: any) => c.name.split(" ")[0])} series={[{ name: "Headroom index", color: "#18b99a", values: d.capacity.categories.map((c: any) => c.score) }]} /> : <Skeleton h={190} />}</ChartCard>
      </div></div>
    <Card title="Recent analytical results" sub="Generated on page load from the live backend">
      <div className="grid g4">{(d?.recent || []).map((r: any, i: number) => <div key={i} className="card" style={{ background: "rgba(5,15,30,.45)" }}><div className="muted xs">{r.title}</div><div style={{ margin: "6px 0", fontWeight: 600 }}>{r.detail}</div><Tag t={r.label} /></div>)}</div></Card>
    <Disclaimer info>Actual observations, derived calculations and illustrative planning assumptions are tagged separately everywhere in ENVORA. Waterbody presence does not establish water supply and national/state electricity statistics do not confirm local grid capacity.</Disclaimer>
  </div>;
}
