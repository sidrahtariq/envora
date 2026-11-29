import React, { useEffect, useState } from "react";
import { Icon, Tag, Modal } from "../components/ui";
import { useApp } from "../hooks/store";
import { useGet } from "../hooks/useApi";

export const NAV = [
  { path: "/overview", label: "Overview", icon: "overview", title: "Environmental Overview" },
  { path: "/site", label: "AI Site Recommendation", icon: "site", title: "AI-Based Site Recommendation" },
  { path: "/whatif", label: "What-If Simulator", icon: "whatif", title: "What-If Simulator" },
  { path: "/explain", label: "Explainable AI", icon: "xai", title: "Explainable AI" },
  { path: "/twin", label: "Environmental Digital Twin", icon: "twin", title: "Environmental Digital Twin" },
  { path: "/risk", label: "Future Risk Prediction", icon: "risk", title: "Future Risk Prediction" },
  { path: "/capacity", label: "Regional Carrying Capacity", icon: "capacity", title: "Regional Carrying Capacity" },
  { path: "/cooling", label: "Smart Cooling Advisor", icon: "cool", title: "Smart Cooling Advisor" },
];
export function Logo({ s = 38 }: { s?: number }) {
  return <div className="brand-mark" style={{ width: s, height: s }}><svg width={s * .55} height={s * .55} viewBox="0 0 24 24"><path d="M5 4h14v4H10v3h8v4h-8v3h9v4H5z" fill="#04101f" /></svg></div>;
}
export default function Shell({ children }: any) {
  const { route, user, logout, region } = useApp();
  const [collapsed, setCollapsed] = useState(false); const [mob, setMob] = useState(false); const [notif, setNotif] = useState(false); const [menu, setMenu] = useState(false); const [about, setAbout] = useState(false);
  const cat = useGet<any>("/api/catalogue"); const cp = useGet<any>("/api/climate/profile");
  const cur = NAV.find(n => route.startsWith(n.path)) || NAV[0];
  useEffect(() => { setMob(false); document.querySelector(".content")?.scrollTo(0, 0); }, [route]);
  const nd = cat.data?.datasets?.length ?? 0;
  const notes = cat.data ? [
    { t: "Datasets integrated", d: `${nd} dataset groups registered from both supplied packages; originals are never modified.`, tag: "Observed Data" },
    { t: "Climate coverage", d: cp.data ? `NASA POWER: ${cp.data.n_days.toLocaleString()} valid days, ${cp.data.first} → ${cp.data.last}. One grid cell only.` : "", tag: "Regional Coverage Indicator" },
    { t: "Electricity records", d: "CEA reports cover 7 months; monthly and cumulative-YTD series are kept separate.", tag: "Observed Data" },
    { t: "Groundwater", d: "CGWB yearbook tables are not machine-readable here; only page-referenced statements are quoted.", tag: "Observed Data" },
    { t: "Planning baselines", d: "Reference JSON files in data/reference are editable and labelled as illustrative.", tag: "Planning Baseline" },
  ] : [];
  return <div className={`shell ${collapsed ? "collapsed" : ""} ${mob ? "mobile-open" : ""}`}>
    <aside className="side" aria-label="Primary navigation">
      <div className="brand"><Logo /><div><b>ENVORA</b><small>Environmental Intelligence</small></div></div>
      <nav className="nav"><div className="nav-sec">Workspace</div>
        {NAV.map((n, i) => <a key={n.path} href={"#" + n.path} className={route.startsWith(n.path) ? "active" : ""} aria-current={route.startsWith(n.path) ? "page" : undefined} title={n.label}><Icon n={n.icon} /><span>{n.label}</span>{i > 0 && <span className="num">{i}</span>}</a>)}</nav>
      <div className="side-foot"><div className="row" style={{ gap: 8 }}><span className="dot" /><b style={{ color: "#fff" }}>Datasets online</b></div><div style={{ marginTop: 4 }}>{nd} sources · local build</div>
        <button className="btn sm" style={{ marginTop: 8, width: "100%" }} onClick={() => setAbout(true)}>Data provenance</button></div>
    </aside>
    <div className="main">
      <header className="top">
        <button className="iconbtn" aria-label="Toggle sidebar" onClick={() => (innerWidth < 860 ? setMob(!mob) : setCollapsed(!collapsed))}><Icon n="menu" /></button>
        <div><div className="crumbs">ENVORA <span style={{ opacity: .5 }}>/</span> {cur.label}</div><h1>{cur.title}</h1></div>
        <div className="spacer" />
        <span className="chip"><Icon n="map" s={14} c="#29c5e8" />Region <b>{region?.name || "Hyderabad study area"}</b></span>
        <span className="chip"><Icon n="sun" s={14} c="#f5b942" />Climate record <b>{cp.data ? `${cp.data.first.slice(0, 4)}–${cp.data.last.slice(0, 4)}` : "…"}</b></span>
        <span className="chip"><span className="dot" />Data <b>{cat.data ? "Loaded" : cat.error ? "API offline" : "Loading"}</b></span>
        <div style={{ position: "relative" }}><button className="iconbtn" aria-label="Notifications" onClick={() => { setNotif(!notif); setMenu(false); }}><Icon n="bell" /><span className="badge">{notes.length}</span></button>
          {notif && <div className="notif"><h4 style={{ marginBottom: 8 }}>Data notices</h4><div className="list">{notes.map((n, i) => <div key={i} className="li"><span className="ic ic-neu"><Icon n="info" s={12} /></span><div><b>{n.t}</b><div>{n.d}</div><Tag t={n.tag} /></div></div>)}</div></div>}</div>
        <div style={{ position: "relative" }}><button className="avatar" style={{ border: 0, cursor: "pointer", color: "#04101f" }} aria-label="User menu" onClick={() => { setMenu(!menu); setNotif(false); }}>{(user || "U").slice(0, 2).toUpperCase()}</button>
          {menu && <div className="notif" style={{ width: 220 }}><b>{user}</b><div className="xs muted">Local development session</div><div className="hr" /><button className="btn sm" style={{ width: "100%" }} onClick={logout}>Sign out</button></div>}</div>
      </header>
      <main className="content" id="main">{children}</main>
    </div>
    {about && <Modal title="Data provenance & methodology" onClose={() => setAbout(false)}>
      <div className="list">{(cat.data?.datasets || []).map((d: any) => <div key={d.id} className="li"><span className="ic ic-neu"><Icon n="db" s={12} /></span><div><b>{d.name}</b> <Tag t={d.label} /><div className="xs">{d.records.toLocaleString()} records · {d.date_range} · {d.coverage}</div><div className="xs muted">Limitations: {d.limitations}</div></div></div>)}</div>
      <div className="hr" /><div className="xs muted">{cat.data?.alignment?.method}</div></Modal>}
  </div>;
}
