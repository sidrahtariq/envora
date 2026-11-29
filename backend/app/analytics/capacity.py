"""Regional Carrying Capacity (Feature 6): transparent preliminary screening, never an allocation of spare capacity."""
from __future__ import annotations
import numpy as np
from ..services import data_service as ds
from ..core.config import GRID_N, LC_CLASSES, TILE
from . import suitability as S, whatif


def _interp(x, pts):
    xs, ys = zip(*pts); return float(np.interp(x, xs, ys))


def assess(params: dict, weights: dict | None = None, priorities: dict | None = None, region: dict | None = None) -> dict:
    wi = whatif.calc(params)
    g = ds.grid(); cfg = ds.reference("suitability_weights")
    sw = S.normalise_weights(weights)
    fg = S.factor_grids(wi["electricity_mwh"])
    score = S.composite(fg, sw)
    mask = np.ones((GRID_N, GRID_N), dtype=bool); region_name = "Full Hyderabad raster tile (78-79°E, 17-18°N)"
    if region:
        if region.get("polygon"):
            mask = S.polygon_mask(region["polygon"]); region_name = "User-drawn polygon"
        elif region.get("bbox"):
            mask = S._bbox_mask(region["bbox"]); region_name = region.get("name", "Selected analysis sector")
    if mask.sum() == 0:
        mask = np.ones_like(mask)
    ncell = int(mask.sum()); area_km2 = ncell * S.cell_area_ha() / 100
    pri = dict(water=0.3, electricity=0.3, land=0.2, climate=0.2)
    if priorities: pri.update({k: float(v) for k, v in priorities.items() if k in pri})
    t = sum(pri.values()) or 1; pri = {k: v / t for k, v in pri.items()}

    # ---- land / terrain
    lc = {int(c): float(g["lc_frac"][i][mask].mean()) for i, c in enumerate(g["lc_codes"])}
    buildable = float(S.buildable_fraction(g, cfg)[mask].mean()) * 100
    land_score = float(fg["land_cover"][mask].mean()); terr_score = float(fg["terrain"][mask].mean())
    land_pressure = 0.5 * (100 - land_score) + 0.3 * (100 - terr_score) + 0.2 * lc.get(50, 0) * 100
    # ---- climate
    clim_score = float(fg["climate"][mask].mean()); clim_pressure = 100 - clim_score
    # ---- water
    gwcfg = ds.reference("environmental_risk_profiles")["groundwater_defaults"]
    stage = gwcfg["hyderabad_district_stage_pct"]
    gw_pressure = _interp(stage, [(0, 0), (70, 40), (90, 75), (100, 95), (120, 100)])
    di_extraction_m3 = 840e6
    share_pct = wi["water_m3"] / di_extraction_m3 * 100
    demand_pressure = float(np.clip(share_pct / 1.0 * 100, 0, 100))
    water_area_ha = float(g["water_frac"][mask].sum() * S.cell_area_ha())
    water_pct = water_area_ha / (area_km2 * 100) * 100
    surf_pressure = float(np.clip(100 - water_pct / 4.0 * 100, 0, 100))
    water_pressure = 0.5 * gw_pressure + 0.2 * demand_pressure + 0.3 * surf_pressure
    # ---- electricity
    te = ds.telangana_electricity(); fl = ds.fleet_intensity()
    ens_pressure = float(np.clip(te["ens_pct_weighted"] / 1.0 * 100, 0, 100))
    req_share = wi["electricity_mwh"] / (te["annualised_requirement_mu"] * 1000) * 100
    share_pressure = float(np.clip(req_share / 1.0 * 100, 0, 100))
    cap_share = wi["peak_facility_mw"] / fl["telangana_capacity_mw"] * 100
    cap_pressure = float(np.clip(cap_share / 2.0 * 100, 0, 100))
    elec_pressure = 0.4 * ens_pressure + 0.3 * share_pressure + 0.3 * cap_pressure

    cats = [
        dict(id="water", name="Water resources", pressure=water_pressure, weight=pri["water"]),
        dict(id="electricity", name="Electricity", pressure=elec_pressure, weight=pri["electricity"]),
        dict(id="land", name="Land & terrain", pressure=land_pressure, weight=pri["land"]),
        dict(id="climate", name="Climate", pressure=clim_pressure, weight=pri["climate"]),
    ]
    for c in cats:
        c["score"] = 100 - c["pressure"]
        c["class"] = "Low pressure" if c["pressure"] < 35 else "Moderate pressure" if c["pressure"] < 60 else "High pressure"
    overall_pressure = sum(c["pressure"] * c["weight"] for c in cats)
    overall = 100 - overall_pressure
    worst = min(c["score"] for c in cats)
    if overall >= 62 and worst >= 40:
        outcome = "Preliminary favourable"
    elif overall < 48 or worst < 30:
        outcome = "Preliminary constrained"
    else:
        outcome = "Insufficient evidence"
    reason = {"Preliminary favourable": "Composite screening score is high and no single resource category falls below the floor, using regional context only.",
              "Preliminary constrained": "Composite score is low or at least one resource category is strongly pressured.",
              "Insufficient evidence": "Mixed signals: composite score and category floors sit between the favourable and constrained limits, and verified local capacity is not in the datasets, so the screening cannot conclude either way."}[outcome]

    # evidence
    ev = [
        dict(cat="Water", item=f"Hyderabad district stage of groundwater extraction {stage}% (state 45.91% in 2024-25)", source="CGWB Year Books 2023-24 p.34 / 2024-25 p.34", label="Observed Data"),
        dict(cat="Water", item=f"Facility water {wi['water_m3']:,.0f} m³/yr = {share_pct:.3f}% of Telangana domestic+industrial groundwater extraction (840 MCM)", source="Derived from user assumptions + CGWB 2023-24 p.34", label="Derived Analysis"),
        dict(cat="Water", item=f"Mapped waterbodies in region: {water_area_ha:,.0f} ha ({water_pct:.2f}% of area)", source="Telangana waterbody layer (SAC)", label="Observed Data"),
        dict(cat="Electricity", item=f"Telangana energy not supplied {te['ens_pct_weighted']:.3f}% (CEA, 7 report months)", source="CEA Power Supply Position", label="Observed Data"),
        dict(cat="Electricity", item=f"Facility demand {wi['electricity_mwh']:,.0f} MWh/yr = {req_share:.3f}% of annualised Telangana requirement ({te['annualised_requirement_mu']:,.0f} MU)", source="Derived", label="Derived Analysis"),
        dict(cat="Electricity", item=f"Facility peak {wi['peak_facility_mw']:.1f} MW vs {fl['telangana_capacity_mw']:,.0f} MW CEA-listed Telangana capacity ({cap_share:.2f}%)", source="CEA CO2 Baseline v22 (capacity as on 31.03.2026)", label="Derived Analysis"),
        dict(cat="Land", item=f"Land cover: built-up {lc.get(50,0)*100:.1f}%, cropland {lc.get(40,0)*100:.1f}%, tree {lc.get(10,0)*100:.1f}%, grass {lc.get(30,0)*100:.1f}%; buildable share {buildable:.1f}%", source="ESA WorldCover 2021", label="Observed Data"),
        dict(cat="Land", item=f"Mean elevation {float(g['elev_mean'][mask].mean()):.0f} m, mean slope {float(g['slope_mean'][mask].mean()):.1f}°", source="SRTM 30 m", label="Observed Data"),
        dict(cat="Climate", item=f"Climate score {clim_score:.0f}/100 (hot days, wet-bulb, free cooling, solar)", source="NASA POWER", label="Derived Analysis"),
    ]
    verify = [
        "Verified water allocation / abstraction permission for the proposed site (groundwater authority, utility or surface-water licence)",
        "Utility confirmation of local grid-connection capacity and substation headroom (TRANSCO / DISCOM)",
        "District- and mandal-level groundwater data (CGWB tables are not machine-readable in the supplied package)",
        "Site-specific flood, geotechnical and land-title assessments",
        "Local emissions factor for the contracted electricity supply",
    ]
    # sector pressure heatmap (3x3) - land/terrain/climate/water-context per sector using the same grids
    sectors = S.sector_stats(score, fg)
    heat = []
    for sct in sectors:
        lp = 0.5 * (100 - sct["factors"]["land_cover"]) + 0.3 * (100 - sct["factors"]["terrain"]) + 0.2 * sct["built_up"]
        wp = 0.5 * gw_pressure + 0.2 * demand_pressure + 0.3 * float(np.clip(100 - sct["water"] / 4.0 * 100, 0, 100))
        cp_ = 100 - sct["factors"]["climate"]
        tot = pri["water"] * wp + pri["electricity"] * elec_pressure + pri["land"] * lp + pri["climate"] * cp_
        heat.append(dict(id=sct["id"], name=sct["name"], bbox=sct["bbox"], water=wp, electricity=elec_pressure, land=lp, climate=cp_, overall=tot))
    demand = dict(water_m3=wi["water_m3"], electricity_mwh=wi["electricity_mwh"], peak_mw=wi["peak_facility_mw"], households=wi["household_equivalents"])
    return dict(label="Preliminary Assessment", outcome=outcome, outcome_reason=reason, overall_score=overall, overall_pressure=overall_pressure,
                categories=cats, region=dict(name=region_name, cells=ncell, area_km2=area_km2),
                land=dict(composition={LC_CLASSES[k]: v * 100 for k, v in lc.items()}, buildable_pct=buildable, colors={LC_CLASSES[k]: ds_color(k) for k in lc}),
                water=dict(gw_stage_pct=stage, gw_pressure=gw_pressure, demand_pressure=demand_pressure, surface_pressure=surf_pressure,
                           waterbody_ha=water_area_ha, waterbody_pct=water_pct, share_of_di_extraction_pct=share_pct),
                electricity=dict(ens_pct=te["ens_pct_weighted"], req_share_pct=req_share, cap_share_pct=cap_share, ens_pressure=ens_pressure, share_pressure=share_pressure, cap_pressure=cap_pressure,
                                 annualised_requirement_mu=te["annualised_requirement_mu"], telangana_capacity_mw=fl["telangana_capacity_mw"], capacity_by_type=fl["telangana_capacity_by_type"],
                                 monthly=te["monthly"]),
                evidence=ev, verification=verify, demand=demand, sector_heatmap=heat, weights=sw, priorities=pri, inputs=wi["inputs"],
                method="Pressure = 0 (none) to 100 (severe). Water = 0.5 groundwater-stage + 0.2 demand share + 0.3 surface-water scarcity. Electricity = 0.4 ENS + 0.3 requirement share + 0.3 capacity share. Land = 0.5 (100 - land score) + 0.3 (100 - terrain score) + 0.2 built-up %. Climate = 100 - climate score. Capacity index = 100 - Σ priority x pressure. Outcome rules: favourable if index ≥ 62 and every category ≥ 40; constrained if index < 48 or any category < 30; otherwise insufficient evidence.")


def ds_color(code):
    from ..core.config import LC_COLORS
    return LC_COLORS.get(int(code), "#888")
