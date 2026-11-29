import React, { useEffect, useRef, useState } from "react";
import { TerrainRenderer, Cam, Scene } from "./renderer";

export type View = { cam: Cam; exag: number; shade: number; hyps: boolean; tick: number };
type Props = { scene: Scene | null; texUrl: string | null; shadeUrl: string | null; view: React.MutableRefObject<View>; subscribe: (f: () => void) => () => void; notify: () => void; prisms: any[]; ring: number[][] | null; onPick?: (p: any) => void; onClickPick?: (p: any) => void; label: string; tint?: string; mode2d: boolean; onFail?: (m: string) => void; imgOverride?: HTMLCanvasElement | null };

function loadImg(u: string) { return new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => rej(new Error("texture failed")); i.src = u; }); }

export default function TwinView(p: Props) {
  const ref = useRef<HTMLCanvasElement>(null); const R = useRef<TerrainRenderer | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(true);
  useEffect(() => { try { R.current = new TerrainRenderer(ref.current!, p.view.current.cam); if (!R.current.ok) setErr("WebGL2 is not available in this browser — use the 2D map layers instead."); } catch (e: any) { setErr("WebGL error: " + e.message); }
    const draw = () => { const r = R.current; if (!r || !r.ok) return; const v = p.view.current; r.cam = v.cam; r.exag = v.exag; r.shadeAmt = v.shade; r.hyps = v.hyps; r.render(); };
    const un = p.subscribe(() => requestAnimationFrame(draw)); const ro = new ResizeObserver(() => requestAnimationFrame(draw)); ro.observe(ref.current!); return () => { un(); ro.disconnect(); }; }, []);
  useEffect(() => { const r = R.current; if (r?.ok && p.scene) { r.setScene(p.scene); p.notify(); } }, [p.scene]);
  useEffect(() => { const r = R.current; if (!r?.ok) return; let dead = false; setBusy(true);
    (async () => { try { if (p.imgOverride) r.setTexture(p.imgOverride); else if (p.texUrl) r.setTexture(await loadImg(p.texUrl)); if (p.shadeUrl) r.setTexture(await loadImg(p.shadeUrl), "shade"); } catch (e: any) { p.onFail?.(e.message); } if (!dead) { setBusy(false); p.notify(); } })(); return () => { dead = true; }; }, [p.texUrl, p.shadeUrl, p.imgOverride]);
  useEffect(() => { const r = R.current; if (r?.ok) { r.setFootprint(p.prisms, p.ring); p.notify(); } }, [p.prisms, p.ring, p.scene]);
  // interaction
  useEffect(() => { const c = ref.current!; let drag: any = null;
    const down = (e: PointerEvent) => { c.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey, moved: 0 }; };
    const move = (e: PointerEvent) => { const rc = c.getBoundingClientRect(); const v = p.view.current;
      if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
        if (drag.pan) { const k = v.cam.dist / 600; v.cam.tx += (-Math.cos(v.cam.yaw) * dx + Math.sin(v.cam.yaw) * dy * (p.mode2d ? 1 : 1.6)) * k; v.cam.tz += (Math.sin(v.cam.yaw) * dx + Math.cos(v.cam.yaw) * dy * (p.mode2d ? 1 : 1.6)) * k; }
        else { v.cam.yaw -= dx * 0.006; if (!p.mode2d) v.cam.pitch = Math.max(0.08, Math.min(1.5, v.cam.pitch + dy * 0.005)); }
        p.notify(); }
      else if (p.onPick) { const hit = R.current?.pick(e.clientX - rc.left, e.clientY - rc.top); p.onPick(hit); } };
    const up = (e: PointerEvent) => { if (drag && drag.moved < 4 && p.onClickPick) { const rc = c.getBoundingClientRect(); p.onClickPick(R.current?.pick(e.clientX - rc.left, e.clientY - rc.top)); } drag = null; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); const v = p.view.current; const s = R.current?.scene; const ext = s ? Math.max(s.wM, s.hM) : 10000; v.cam.dist = Math.max(ext * 0.04, Math.min(ext * 3, v.cam.dist * Math.exp(e.deltaY * 0.0012))); p.notify(); };
    const key = (e: KeyboardEvent) => { const v = p.view.current; const k = e.key; let used = true; if (k === "ArrowLeft") v.cam.yaw += 0.1; else if (k === "ArrowRight") v.cam.yaw -= 0.1; else if (k === "ArrowUp") v.cam.pitch = Math.min(1.5, v.cam.pitch + 0.06); else if (k === "ArrowDown") v.cam.pitch = Math.max(0.08, v.cam.pitch - 0.06); else if (k === "+" || k === "=") v.cam.dist *= 0.85; else if (k === "-") v.cam.dist *= 1.18; else used = false; if (used) { e.preventDefault(); p.notify(); } };
    const leave = () => p.onPick?.(null);
    c.addEventListener("pointerdown", down); c.addEventListener("pointermove", move); c.addEventListener("pointerup", up); c.addEventListener("wheel", wheel, { passive: false }); c.addEventListener("keydown", key); c.addEventListener("contextmenu", e => e.preventDefault()); c.addEventListener("pointerleave", leave);
    return () => { c.removeEventListener("pointerdown", down); c.removeEventListener("pointermove", move); c.removeEventListener("pointerup", up); c.removeEventListener("wheel", wheel); c.removeEventListener("keydown", key); c.removeEventListener("pointerleave", leave); }; }, [p.mode2d, p.onPick, p.onClickPick]);
  return <div className="twin-pane"><canvas ref={ref} tabIndex={0} aria-label={`3D terrain view: ${p.label}. Drag to rotate, shift-drag or right-drag to pan, scroll to zoom, arrow keys to orbit.`} style={{ width: "100%", height: "100%", display: "block", touchAction: "none", outline: "none" }} />
    <span className="twin-label" style={{ borderColor: p.tint }}>{p.label}</span>{busy && !err && <div className="twin-busy">Loading terrain…</div>}{err && <div className="twin-busy" role="alert">{err}</div>}</div>;
}
