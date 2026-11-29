import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../hooks/store";
import { Icon } from "../components/ui";
import { Logo } from "../layouts/Shell";

function Contours() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, x = c.getContext("2d")!; let raf = 0; const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = (t: number) => { const w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio; if (c.width !== w * d) { c.width = w * d; c.height = h * d; } x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h);
      for (let i = 0; i < 26; i++) { x.beginPath(); for (let px = 0; px <= w; px += 8) { const py = h * (i / 26) + Math.sin(px * .008 + i * .5 + t * .0004) * 26 + Math.sin(px * .021 - i * .3 + t * .0003) * 12 + Math.cos(i * .4 + px * .003) * 18; px ? x.lineTo(px, py) : x.moveTo(px, py); }
        x.strokeStyle = `rgba(${i % 3 ? "41,197,232" : "24,185,154"},${.05 + (i % 5) * .035})`; x.lineWidth = i % 5 === 0 ? 1.6 : 1; x.stroke(); }
      const g = x.createRadialGradient(w * .7, h * .3, 10, w * .7, h * .3, w * .5); g.addColorStop(0, "rgba(40,123,255,.28)"); g.addColorStop(1, "transparent"); x.fillStyle = g; x.fillRect(0, 0, w, h);
      if (!reduce) raf = requestAnimationFrame(draw); };
    raf = requestAnimationFrame(draw); return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} aria-hidden />;
}
export default function Login() {
  const { login } = useApp(); const [u, setU] = useState("analyst@envora.local"); const [p, setP] = useState(""); const [show, setShow] = useState(false); const [rem, setRem] = useState(true); const [err, setErr] = useState("");
  const submit = (e: React.FormEvent) => { e.preventDefault(); if (!u.trim()) return setErr("Enter an email or username"); if (p.length < 1) return setErr("Enter a password (any value works in this local build)"); login(u.trim()); };
  return <div className="login">
    <div className="login-l"><Contours />
      <div className="row" style={{ gap: 12 }}><Logo s={44} /><div><b style={{ fontSize: 22, letterSpacing: ".2em" }}>ENVORA</b><div className="xs muted" style={{ letterSpacing: ".1em", textTransform: "uppercase" }}>Environmental Intelligence Platform</div></div></div>
      <div className="col" style={{ gap: 20 }}><h1>Find where data centres can be built <span style={{ background: "var(--grad)", WebkitBackgroundClip: "text", color: "transparent" }}>with the environment in mind.</span></h1>
        <p style={{ color: "#a9bcd2", maxWidth: 520, fontSize: 15 }}>Screen land, water, power, carbon and climate evidence for the Hyderabad region — explainable scores, scenario simulation, a 3D terrain twin, forward risk and cooling guidance, all computed from your cleaned datasets.</p>
        <div className="feats"><div><b>48,192 waterbodies</b>Telangana polygons mapped</div><div><b>SRTM + WorldCover</b>30 m terrain · 10 m land cover</div><div><b>CEA + NASA POWER</b>Electricity, carbon, climate</div><div><b>Explainable by design</b>Exact Shapley attributions</div></div></div>
      <div className="xs muted">Preliminary site-screening guidance — not statutory site approval.</div></div>
    <div className="login-r"><form className="login-box" onSubmit={submit}>
      <div><h2>Welcome back</h2><p className="muted" style={{ margin: "6px 0 0" }}>Sign in to your ENVORA workspace.</p></div>
      <div className="field"><label htmlFor="u">Email or username</label><input id="u" className="inp" value={u} onChange={e => { setU(e.target.value); setErr(""); }} autoComplete="username" /></div>
      <div className="field"><label htmlFor="p">Password</label><div className="pw"><input id="p" className="inp" type={show ? "text" : "password"} value={p} onChange={e => { setP(e.target.value); setErr(""); }} autoComplete="current-password" placeholder="Enter any password" />
        <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}><Icon n={show ? "eyeoff" : "eye"} s={18} /></button></div></div>
      <label className="check"><input type="checkbox" checked={rem} onChange={e => setRem(e.target.checked)} />Remember me on this device</label>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn primary" style={{ padding: "12px 16px", fontSize: 15 }} type="submit">Sign in</button>
      <div className="disclaimer info" style={{ fontSize: 12 }}><Icon n="info" s={14} /><div>Local development build: sign-in is a session gate only (no accounts or server-side authentication). Any non-empty credentials work.</div></div>
    </form></div></div>;
}
