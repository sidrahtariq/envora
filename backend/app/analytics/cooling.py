"""Smart Cooling Advisor (Feature 7): compares four cooling technologies using NASA POWER climate and benchmark ranges."""
from __future__ import annotations
import numpy as np
from ..services import data_service as ds


def _clip01(x): return float(np.clip(x, 0, 1))


def climate_stress() -> dict:
    cp = ds.climate_profile(); bm = ds.reference("cooling_benchmarks")["climate_stress_definition"]
    lo, hi = bm["dry_bulb_reference_range_c"]; wlo, whi = bm["wet_bulb_reference_range_c"]; dlo, dhi = bm["wet_bulb_depression_reference_range_c"]
    dry = _clip01(0.5 * cp["hot_share_35"] / 0.4 + 0.5 * (cp["mean_tmax"] - lo) / (hi - lo))
    wet = _clip01((cp["tw_p95"] - wlo) / (whi - wlo))
    depr = _clip01(1 - (cp["tw_depr_mean"] - dlo) / (dhi - dlo))      # low depression -> poor evaporative performance
    return dict(dry_bulb=dry, wet_bulb=wet, evaporative=depr, mixed=(dry + wet + depr) / 3,
                inputs=dict(hot_share_35=cp["hot_share_35"], mean_tmax=cp["mean_tmax"], tw_p95=cp["tw_p95"], tw_depr_mean=cp["tw_depr_mean"]))


def advise(it_mw=20.0, util=0.85, hours=8760, ef=0.70, water_scarcity=0.5, priorities=None, wue_cap=None) -> dict:
    """water_scarcity 0..1 (user-entered); priorities: water, energy, climate, simplicity weights."""
    bm = ds.reference("cooling_benchmarks")
    pri = dict(water=0.35, energy=0.30, climate=0.20, simplicity=0.15)
    if priorities:
        pri.update({k: float(v) for k, v in priorities.items() if k in pri})
    s = sum(pri.values()) or 1; pri = {k: v / s for k, v in pri.items()}
    st = climate_stress()
    # effective water weight grows with user-entered scarcity
    wmult = 0.4 + 1.6 * water_scarcity
    techs = []
    for t in bm["technologies"]:
        d = t["stress_driver"]
        stress = {"dry_bulb": st["dry_bulb"], "wet_bulb": st["wet_bulb"], "wet_bulb_depression": st["evaporative"], "mixed": st["mixed"]}[d]
        pue = t["pue_range"][0] + (t["pue_range"][1] - t["pue_range"][0]) * stress
        # water use rises with heat load (dry-bulb stress) for wet systems; for air-cooled it stays at the low end
        wstress = st["dry_bulb"] if t["id"] != "air" else st["dry_bulb"] * 0.8
        if t["id"] == "evaporative":
            wstress = 0.5 * st["dry_bulb"] + 0.5 * (1 - st["evaporative"])
        wue = t["wue_range"][0] + (t["wue_range"][1] - t["wue_range"][0]) * wstress
        kwh = it_mw * 1000 * hours * util * pue
        water_m3 = kwh * wue / 1000
        carbon_t = kwh * ef / 1000
        # sub-scores 0-100
        all_pue = [(x["pue_range"][0], x["pue_range"][1]) for x in bm["technologies"]]
        pmin, pmax = min(a for a, _ in all_pue), max(b for _, b in all_pue)
        energy_score = 100 * (1 - (pue - pmin) / (pmax - pmin))
        wmax = max(x["wue_range"][1] for x in bm["technologies"])
        water_score = 100 * (1 - wue / wmax)
        climate_fit = 100 * (1 - stress)
        simp = 100 * (1 - (t["complexity"] - 1) / 4)
        water_w = pri["water"] * wmult
        tot = water_w + pri["energy"] + pri["climate"] + pri["simplicity"]
        comp = (water_w * water_score + pri["energy"] * energy_score + pri["climate"] * climate_fit + pri["simplicity"] * simp) / tot
        over_cap = wue_cap is not None and wue > wue_cap
        techs.append(dict(id=t["id"], name=t["name"], pue=pue, wue=wue, pue_range=t["pue_range"], wue_range=t["wue_range"],
                          annual_mwh=kwh / 1000, water_m3=water_m3, carbon_t=carbon_t, energy_score=energy_score, water_score=water_score,
                          climate_score=climate_fit, simplicity_score=simp, composite=comp - (25 if over_cap else 0),
                          exceeds_water_cap=bool(over_cap), complexity=t["complexity"], capex_index=t["capex_index"], stress=stress,
                          advantages=t["advantages"], limitations=t["limitations"], recommended_conditions=t["recommended_conditions"]))
    techs.sort(key=lambda x: -x["composite"])
    for i, t in enumerate(techs):
        t["rank"] = i + 1
    best = techs[0]
    cp = ds.climate_profile()
    mon = cp["monthly"]
    # seasonal mode: months where evaporative effectiveness is good (wet-bulb depression above median)
    med = np.median([m["TW_DEPR"] for m in mon])
    dry_months = [m["MO"] for m in mon if m["TW_DEPR"] >= med]
    cfg = f"{best['name']} as primary"
    expl = [
        f"Hyderabad NASA POWER record ({cp['first']} to {cp['last']}): mean {cp['mean_t']:.1f} °C, mean daily maximum {cp['mean_tmax']:.1f} °C, {cp['hot_days_per_year']:.0f} days/yr ≥ 35 °C, mean RH {cp['rh']:.0f} %.",
        f"Mean wet-bulb depression is {cp['tw_depr_mean']:.1f} °C (dry months {', '.join(str(m) for m in dry_months)}), which governs how well evaporative cooling can work.",
        f"With a user water-scarcity setting of {water_scarcity*100:.0f} %, the water criterion is weighted x{wmult:.2f}.",
        f"{best['name']} ranks first (composite {best['composite']:.0f}/100): estimated PUE {best['pue']:.2f} and WUE {best['wue']:.2f} L/kWh from the benchmark ranges scaled by climate stress {best['stress']:.2f}.",
    ]
    hybrid_note = None
    if best["id"] in ("hybrid", "water", "evaporative"):
        hybrid_note = "A hybrid operating strategy (dry mode in cool/humid periods, wet assist in peak heat) is the usual way to trade water against efficiency; confirm with an engineering study."
    return dict(technologies=techs, recommended=best["id"], recommended_name=best["name"], configuration=cfg, priorities=pri, water_multiplier=wmult,
                stress=st, explanation=expl, hybrid_note=hybrid_note, climate=dict(
                    mean_t=cp["mean_t"], mean_tmax=cp["mean_tmax"], mean_tmin=cp["mean_tmin"], rh=cp["rh"], ws=cp["ws"], solar=cp["solar"], precip=cp["annual_precip_mm"],
                    tw_mean=cp["tw_mean"], tw_depr=cp["tw_depr_mean"], hot_days=cp["hot_days_per_year"], monthly=mon),
                label="Reference Benchmark", disclaimer=bm["_meta"]["status"],
                coverage="Regional Coverage Indicator: single NASA POWER grid cell at 17.385°N, 78.4867°E.")
