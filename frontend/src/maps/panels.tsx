import React from "react";
import { BASEMAPS } from "./GeoMap";
import { Icon } from "../components/ui";

export function MapLayerPanel({ layers, setLayers, items, opacity, setOpacity, basemap, setBasemap, extra }: any) {
  return <div className="map-panel map-layers" onPointerDown={e => e.stopPropagation()}>
    <h4>Layers</h4>
    {items.map(([k, l]: string[]) => <label key={k} className="check"><input type="checkbox" checked={!!layers[k]} onChange={e => setLayers({ ...layers, [k]: e.target.checked })} />{l}</label>)}
    {setOpacity && <><h4 style={{ marginTop: 8 }}>Overlay opacity</h4><input type="range" min={0.2} max={1} step={0.05} value={opacity} style={{ ["--p" as any]: ((opacity - 0.2) / 0.8) * 100 + "%" }} onChange={e => setOpacity(+e.target.value)} aria-label="Overlay opacity" /></>}
    {setBasemap && <><h4 style={{ marginTop: 8 }}>Basemap</h4><select className="inp" value={basemap} onChange={e => setBasemap(e.target.value)} aria-label="Basemap">{Object.entries(BASEMAPS).map(([k, v]: any) => <option key={k} value={k}>{v.name}</option>)}</select></>}
    {extra}</div>;
}
export function SuitLegend({ title = "Suitability score", labels }: { title?: string; labels?: string[] }) {
  return <div className="map-panel map-legend"><b style={{ fontSize: 11.5 }}>{title}</b>
    <div className="bar" style={{ background: "linear-gradient(90deg,#f06565,#f5826a 35%,#f5b942 50%,#18b99a 62%,#29c5e8 75%,#287bff)" }} />
    <div className="row" style={{ justifyContent: "space-between", fontSize: 10.5, color: "#a9bcd2" }}>{(labels || ["Low", "Moderate", "High"]).map(l => <span key={l}>{l}</span>)}</div>
    <div className="lg"><i style={{ background: "#2f8cff" }} />Mapped waterbody</div><div className="lg"><i style={{ background: "transparent", border: "1.5px dashed #29c5e8" }} />Raster coverage</div></div>;
}
export function LcLegend({ colors, names }: { colors: Record<string, string>; names: Record<string, string> }) {
  return <div className="map-panel map-legend"><b style={{ fontSize: 11.5 }}>ESA WorldCover 2021</b>{Object.keys(names).map(k => <div className="lg" key={k}><i style={{ background: colors[k] }} />{names[k]}</div>)}</div>;
}
