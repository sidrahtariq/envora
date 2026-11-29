import React, { createContext, useContext, useEffect, useMemo, useState } from "react";

export interface Inputs { it_load_mw: number; pue: number; utilisation_pct: number; operating_hours_per_year: number; wue_l_per_kwh: number; emission_factor_kg_per_kwh: number; assessment_years: number }
export interface Ctx {
  user: string | null; login: (u: string) => void; logout: () => void;
  weights: Record<string, number>; setWeights: (w: Record<string, number>) => void;
  inputs: Inputs; setInputs: (i: Inputs) => void; landHa: number; setLandHa: (n: number) => void;
  zone: string; setZone: (z: string) => void;
  site: { lon: number; lat: number } | null; setSite: (s: any) => void;
  region: any; setRegion: (r: any) => void;
  nav: (p: string) => void; route: string;
}
const C = createContext<Ctx>(null as any);
export const useApp = () => useContext(C);
const store = {
  get: (k: string, d: any) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set: (k: string, v: any) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
export const DEFAULT_WEIGHTS = { land_cover: .30, terrain: .15, climate: .20, water: .15, electricity: .10, carbon: .10 };
export const DEFAULT_INPUTS: Inputs = { it_load_mw: 20, pue: 1.35, utilisation_pct: 85, operating_hours_per_year: 8760, wue_l_per_kwh: 1.2, emission_factor_kg_per_kwh: 0.70, assessment_years: 10 };

export function Provider({ children }: any) {
  const [user, setUser] = useState<string | null>(store.get("envora.user", null));
  const [weights, setW] = useState(store.get("envora.weights", DEFAULT_WEIGHTS));
  const [inputs, setI] = useState<Inputs>({ ...DEFAULT_INPUTS, ...store.get("envora.inputs", {}) });
  const [landHa, setLandHa] = useState<number>(store.get("envora.landHa", 15));
  const [zone, setZone] = useState("A");
  const [site, setSite] = useState<any>(null);
  const [region, setRegion] = useState<any>(null);
  const [route, setRoute] = useState(location.hash.slice(1) || "/overview");
  useEffect(() => { const f = () => setRoute(location.hash.slice(1) || "/overview"); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const v = useMemo<Ctx>(() => ({
    user, login: u => { store.set("envora.user", u); setUser(u); }, logout: () => { store.set("envora.user", null); setUser(null); location.hash = "/overview"; },
    weights, setWeights: w => { store.set("envora.weights", w); setW(w); }, inputs, setInputs: i => { store.set("envora.inputs", i); setI(i); },
    landHa, setLandHa: n => { store.set("envora.landHa", n); setLandHa(n); }, zone, setZone, site, setSite, region, setRegion,
    nav: p => { location.hash = p; }, route,
  }), [user, weights, inputs, landHa, zone, site, region, route]);
  return <C.Provider value={v}>{children}</C.Provider>;
}
