"""What-If Simulator (Feature 2): explicit, reproducible formulas with units."""
from __future__ import annotations
from ..services import data_service as ds

LIMITS_KEY = "input_limits"


def validate(p: dict) -> dict:
    base = ds.reference("data_center_baseline")
    lim = base[LIMITS_KEY]
    out = {}
    defaults = dict(it_load_mw=base["it_load_mw"], pue=base["pue"], utilisation_pct=base["utilisation_pct"],
                    operating_hours_per_year=base["operating_hours_per_year"], wue_l_per_kwh=base["wue_l_per_kwh"],
                    emission_factor_kg_per_kwh=base["emission_factor_kg_per_kwh"], assessment_years=base["assessment_years"])
    errs = []
    for k, d in defaults.items():
        v = p.get(k, d)
        try:
            v = float(v)
        except Exception:
            errs.append(f"{k} must be a number"); v = d
        lo, hi = lim.get(k, (0, 8760)) if k != "operating_hours_per_year" else base["hours_per_year_limits"]
        if not (lo <= v <= hi):
            errs.append(f"{k} must be between {lo} and {hi}")
        out[k] = v
    if errs:
        raise ValueError("; ".join(errs))
    return out


def calc(p: dict) -> dict:
    """Annual electricity = IT load x PUE x hours x utilisation; water = kWh x WUE; carbon = kWh x EF."""
    p = validate(p)
    it_kw = p["it_load_mw"] * 1000.0
    util = p["utilisation_pct"] / 100.0
    kwh_it = it_kw * p["operating_hours_per_year"] * util
    kwh = kwh_it * p["pue"]
    litres = kwh * p["wue_l_per_kwh"]
    kg = kwh * p["emission_factor_kg_per_kwh"]
    res = dict(inputs=p,
               electricity_mwh=kwh / 1000.0, it_electricity_mwh=kwh_it / 1000.0, overhead_mwh=(kwh - kwh_it) / 1000.0,
               water_litres=litres, water_m3=litres / 1000.0, water_mcm=litres / 1e9,
               carbon_t=kg / 1000.0, avg_facility_mw=kwh / 1000.0 / p["operating_hours_per_year"],
               peak_facility_mw=p["it_load_mw"] * p["pue"])
    d = ds.reference("water_demand_scenarios")
    hh_m3 = d["per_capita_litres_per_day"] * d["household_size"] * 365 / 1000.0
    res["household_equivalents"] = res["water_m3"] / hh_m3
    res["formulas"] = [
        dict(name="Annual electricity", formula="E (kWh) = IT load (kW) x PUE x operating hours x utilisation",
             worked=f"{p['it_load_mw']:g} MW x 1000 x {p['pue']:g} x {p['operating_hours_per_year']:g} h x {util:g} = {kwh:,.0f} kWh = {kwh/1000:,.0f} MWh", label="Derived Analysis"),
        dict(name="Annual water", formula="W (L) = E (kWh) x WUE (L/kWh)  ->  m3 = L / 1000",
             worked=f"{kwh:,.0f} kWh x {p['wue_l_per_kwh']:g} L/kWh = {litres:,.0f} L = {litres/1000:,.0f} m3", label="Derived Analysis"),
        dict(name="Annual carbon", formula="C (kg CO2) = E (kWh) x EF (kg CO2/kWh)  ->  t = kg / 1000",
             worked=f"{kwh:,.0f} kWh x {p['emission_factor_kg_per_kwh']:g} kg/kWh = {kg:,.0f} kg = {kg/1000:,.0f} t CO2", label="Derived Analysis"),
    ]
    return res


def sensitivity(p: dict, pct=20.0) -> list:
    base = calc(p)
    rows = []
    for k, lab in [("it_load_mw", "IT load"), ("pue", "PUE"), ("utilisation_pct", "Utilisation"), ("operating_hours_per_year", "Operating hours"),
                   ("wue_l_per_kwh", "WUE"), ("emission_factor_kg_per_kwh", "Emission factor")]:
        lo = dict(base["inputs"]); hi = dict(base["inputs"])
        lim = ds.reference("data_center_baseline")[LIMITS_KEY].get(k, [0, 1e9]) if k != "operating_hours_per_year" else [1, 8760]
        lo[k] = max(lim[0], lo[k] * (1 - pct / 100)); hi[k] = min(lim[1], hi[k] * (1 + pct / 100))
        a, b = calc(lo), calc(hi)
        rows.append(dict(parameter=lab, key=k,
                         electricity=[(a["electricity_mwh"] / base["electricity_mwh"] - 1) * 100, (b["electricity_mwh"] / base["electricity_mwh"] - 1) * 100],
                         water=[(a["water_m3"] / base["water_m3"] - 1) * 100 if base["water_m3"] else 0, (b["water_m3"] / base["water_m3"] - 1) * 100 if base["water_m3"] else 0],
                         carbon=[(a["carbon_t"] / base["carbon_t"] - 1) * 100 if base["carbon_t"] else 0, (b["carbon_t"] / base["carbon_t"] - 1) * 100 if base["carbon_t"] else 0]))
    return rows


def baselines() -> dict:
    te = ds.telangana_electricity()
    fi = ds.latest_fleet_intensity("Telangana")
    ev = {e["indicator"] + e["report_year"]: e for e in ds.gw_evidence()}
    return dict(
        electricity=dict(value_mwh=te["annualised_requirement_mu"] * 1000, label="Derived Analysis",
                         basis="Telangana mean monthly energy requirement (7 CEA report months) x 12; seasonal bias possible"),
        water=dict(value_m3=840e6, label="Observed Data", basis="Telangana domestic + industrial groundwater extraction 840 MCM (CGWB Year Book 2023-24, PDF p.34)",
                   total_extraction_m3=8085e6),
        carbon=dict(value_t=fi["emis_t"], label="Derived Analysis", basis=f"Emissions of CEA-listed Telangana generating units FY {fi['financial_year']} (sum of absolute emissions)"))


def timeline(p: dict, ramp_years=2, decarb_pct=0.0) -> list:
    """Year-by-year proposed scenario with optional utilisation ramp and grid decarbonisation (user assumptions)."""
    base = calc(p); n = int(base["inputs"]["assessment_years"])
    rows = []; cum_e = cum_w = cum_c = 0.0
    for y in range(1, n + 1):
        ramp = min(1.0, y / ramp_years) if ramp_years > 0 else 1.0
        ef = 1 - decarb_pct / 100 * (y - 1)
        e = base["electricity_mwh"] * ramp; w = base["water_m3"] * ramp; c = base["carbon_t"] * ramp * max(ef, 0)
        cum_e += e; cum_w += w; cum_c += c
        rows.append(dict(year=y, electricity_mwh=e, water_m3=w, carbon_t=c, cum_electricity_mwh=cum_e, cum_water_m3=cum_w, cum_carbon_t=cum_c, ramp=ramp))
    return rows


def full(p: dict, ramp_years=2, decarb_pct=0.0) -> dict:
    base = calc(p)
    presets = ds.reference("scenario_presets")["presets"]
    comp = []
    for pr in presets:
        q = dict(pr); q.update({k: v for k, v in p.items() if k in ("operating_hours_per_year", "emission_factor_kg_per_kwh", "assessment_years", "pue", "utilisation_pct", "wue_l_per_kwh") and True})
        # presets keep their own sizing but inherit the user's non-size assumptions so comparison is like-for-like
        q["it_load_mw"] = pr["it_load_mw"]
        r = calc(q); comp.append(dict(id=pr["id"], name=pr["name"], it_load_mw=pr["it_load_mw"], electricity_mwh=r["electricity_mwh"], water_m3=r["water_m3"], carbon_t=r["carbon_t"]))
    b = baselines()
    prop = dict(electricity_pct=base["electricity_mwh"] / b["electricity"]["value_mwh"] * 100,
                water_pct=base["water_m3"] / b["water"]["value_m3"] * 100,
                carbon_pct=base["carbon_t"] / b["carbon"]["value_t"] * 100)
    return dict(result=base, comparison=comp, baselines=b, percent_of_baseline=prop, sensitivity=sensitivity(p),
                timeline=timeline(p, ramp_years, decarb_pct), label="Illustrative Scenario",
                note="Outputs are calculated from the user-entered assumptions shown; they are scenario estimates, not measurements.")
