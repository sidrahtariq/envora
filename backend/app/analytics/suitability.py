"""Multi-criteria site-suitability model (Feature 1) - fully vectorised over the 400x400 analysis grid.

Every factor sub-score is 0-100 and computed from actual raster/vector derived values;
the composite is the configurable weighted sum from data/reference/suitability_weights.json.
"""
from __future__ import annotations
import hashlib, json, math
from functools import lru_cache
import numpy as np
from scipy import ndimage as ndi

from ..services import data_service as ds
from ..core.config import TILE, GRID_N, LC_CLASSES

FACTORS = ["land_cover", "terrain", "climate", "water", "electricity", "carbon"]


def _curve(x, pts):
    xs, ys = zip(*pts)
    return np.interp(x, xs, ys)


def normalise_weights(w: dict | None) -> dict:
    base = ds.reference("suitability_weights")["weights"]
    w = {k: float(max(0.0, (w or {}).get(k, base[k]))) for k in FACTORS}
    s = sum(w.values())
    if s <= 0:
        w = dict(base); s = sum(w.values())
    return {k: v / s for k, v in w.items()}


def apply_profile(weights: dict, profile: str) -> dict:
    cfg = ds.reference("suitability_weights")["weight_profiles"].get(profile, {})
    m = cfg.get("multipliers", {})
    return normalise_weights({k: weights[k] * m.get(k, 1.0) for k in FACTORS})


def regional_context(facility_mwh: float = 0.0) -> dict:
    """Region-wide (non-spatial) context values from CEA electricity + CEA CO2 + CGWB evidence."""
    cfg = ds.reference("suitability_weights")
    te = ds.telangana_electricity()
    ens = te["ens_pct_weighted"]
    share_pct = (facility_mwh / (te["annualised_requirement_mu"] * 1000.0)) * 100 if te["annualised_requirement_mu"] else 0
    elec = 100 * max(0.0, 1 - ens / cfg["electricity"]["ens_pct_zero_score"]) - cfg["electricity"]["share_penalty_per_pct"] * share_pct
    elec = float(np.clip(elec, 0, 100))
    fi = ds.latest_fleet_intensity("Telangana")
    lo, hi = cfg["carbon"]["intensity_range_t_per_mwh"]
    carbon = float(np.clip(100 * (1 - (fi["t_per_mwh"] - lo) / (hi - lo)), 0, 100))
    gw = cfg["groundwater_stress_penalty"]
    pen = 0.0
    if gw["enabled"]:
        for thr, p in gw["stage_pct_thresholds"]:
            if gw["applied_stage_pct"] >= thr:
                pen = p; break
    return dict(electricity=elec, carbon=carbon, gw_penalty=pen, ens_pct=ens, share_pct=share_pct,
                fleet_intensity=fi["t_per_mwh"], fleet_fy=fi["financial_year"],
                annualised_requirement_mu=te["annualised_requirement_mu"])


def climate_score_grid(elev) -> tuple[np.ndarray, dict]:
    cfg = ds.reference("suitability_weights")["climate"]
    cp = ds.climate_profile()
    delta = cfg["lapse_rate_c_per_m"] * (elev - ds.NASA_POINT["merra_elev_m"])      # degC shift vs NASA grid cell
    deltas, shares = ds.hot_share_curve()
    hot = np.interp(delta, deltas, shares)
    s_hot = 100 * np.clip(1 - hot / cfg["hot_share_zero_score"], 0, 1)
    lo, hi = cfg["wet_bulb_range_c"]
    tw = cp["tw_mean"] + delta                       # wet-bulb shifts approx. with temperature
    s_tw = 100 * np.clip(1 - (tw - lo) / (hi - lo), 0, 1)
    # free-cooling share: fraction of days with mean T < threshold after shift
    d = ds.climate_daily().dropna(subset=["T2M"])
    ds_ = np.linspace(-4, 4, 81)
    fc = np.array([(d.T2M + x < cfg["free_cooling_mean_temp_c"]).mean() for x in ds_])
    free_share = np.interp(delta, ds_, fc)
    s_free = 100 * np.clip(free_share / 0.4, 0, 1)
    slo, shi = cfg["solar_range_kwh_m2_day"]
    s_sol = 100 * np.clip((cp["solar"] - slo) / (shi - slo), 0, 1)
    c = cfg["components"]
    score = c["hot_days"] * s_hot + c["wet_bulb"] * s_tw + c["free_cooling"] * s_free + c["solar"] * s_sol
    return score, dict(delta_c=delta, hot_share=hot, s_hot=s_hot, s_tw=s_tw, s_free=s_free, s_solar=s_sol)


def factor_grids(facility_mwh: float = 0.0) -> dict:
    g = ds.grid()
    cfg = ds.reference("suitability_weights")
    N = GRID_N
    codes = list(g["lc_codes"])
    # land cover
    lcs = cfg["land_cover_scores"]
    land = np.zeros((N, N))
    for i, c in enumerate(codes):
        land += g["lc_frac"][i] * float(lcs[str(int(c))])
    # terrain
    slope_s = _curve(0.6 * g["slope_mean"] + 0.4 * g["slope_p90"], cfg["slope_curve_deg"])
    hand_s = _curve(g["hand_m"], cfg["hand_curve_m"])
    near = g["dist_large_m"] <= cfg["hand_applies_within_m"]
    hand_s = np.where(near, hand_s, 100.0)
    terrain = 0.75 * slope_s + 0.25 * hand_s
    # climate (elevation-adjusted from the single NASA POWER cell)
    climate, cdet = climate_score_grid(g["elev_mean"])
    # water context
    prox = _curve(g["dist_large_m"], cfg["water_proximity_curve_m"])
    dens = 100 * np.clip(np.log10(1 + np.maximum(g["water_ha_5km"], 0)) / math.log10(1 + cfg["water_density_ref_ha"]), 0, 1)
    wb = cfg["water_blend"]
    rc = regional_context(facility_mwh)
    water = np.clip(wb["proximity"] * prox + wb["density"] * dens - rc["gw_penalty"], 0, 100)
    elec = np.full((N, N), rc["electricity"]); carbon = np.full((N, N), rc["carbon"])
    return dict(land_cover=land, terrain=terrain, climate=climate, water=water, electricity=elec, carbon=carbon,
                _detail=dict(slope_score=slope_s, hand_score=hand_s, prox=prox, dens=dens, climate=cdet, regional=rc))


def composite(fg: dict, weights: dict) -> np.ndarray:
    return sum(weights[k] * fg[k] for k in FACTORS)


def cell_area_ha() -> float:
    return ds.grid()["meta"]["cell_ha"]


def buildable_fraction(g, cfg):
    codes = list(g["lc_codes"])
    b = np.zeros_like(g["slope_mean"], dtype=float)
    for i, c in enumerate(codes):
        if int(c) in cfg["feasibility"]["buildable_classes"]:
            b += g["lc_frac"][i]
    b = np.where(g["slope_mean"] > cfg["feasibility"]["max_slope_mean_deg"], 0, b)
    return b


def window_cells(land_ha: float) -> int:
    return int(max(2, math.ceil(math.sqrt(max(land_ha, 0.5) / cell_area_ha()) * 1.6)))


def candidate_surface(score: np.ndarray, land_ha: float, bbox=None, mask=None) -> tuple[np.ndarray, np.ndarray]:
    """Mean score over a footprint-sized window, set to NaN where the window cannot host the required land."""
    g = ds.grid(); cfg = ds.reference("suitability_weights")
    w = window_cells(land_ha)
    smooth = ndi.uniform_filter(score, size=w, mode="nearest")
    build = ndi.uniform_filter(buildable_fraction(g, cfg), size=w, mode="nearest") * (w * w) * cell_area_ha()
    wf = ndi.uniform_filter(g["water_frac"].astype(float), size=w, mode="nearest")
    ok = (build >= land_ha) & (wf <= cfg["feasibility"]["max_window_water_frac"])
    surf = np.where(ok, smooth, np.nan)
    if bbox is not None:
        surf = np.where(_bbox_mask(bbox), surf, np.nan)
    if mask is not None:
        surf = np.where(mask, surf, np.nan)
    return surf, ok


def _bbox_mask(b):
    N = GRID_N
    cols = (TILE["west"] + (np.arange(N) + 0.5) / N); rows = (TILE["north"] - (np.arange(N) + 0.5) / N)
    mx = (cols >= b[0]) & (cols <= b[2]); my = (rows >= b[1]) & (rows <= b[3])
    return my[:, None] & mx[None, :]


def polygon_mask(poly):
    """poly: list of [lon,lat] -> boolean grid mask using PIL rasterisation (no fake geometry)."""
    from PIL import Image, ImageDraw
    N = GRID_N
    img = Image.new("L", (N, N), 0)
    pts = [((x - TILE["west"]) * N, (TILE["north"] - y) * N) for x, y in poly]
    ImageDraw.Draw(img).polygon(pts, fill=1, outline=1)
    return np.array(img, dtype=bool)


def rc_to_lonlat(r, c):
    N = GRID_N
    return TILE["west"] + (c + 0.5) / N, TILE["north"] - (r + 0.5) / N


def lonlat_to_rc(lon, lat):
    N = GRID_N
    c = int(np.clip(math.floor((lon - TILE["west"]) * N), 0, N - 1)); r = int(np.clip(math.floor((TILE["north"] - lat) * N), 0, N - 1))
    return r, c


def cell_profile(r, c, fg, weights, radius_cells=0):
    """Full attribute profile for a cell (or mean over a window) - all values from actual derived grids."""
    g = ds.grid()
    sl = (slice(max(0, r - radius_cells), r + radius_cells + 1), slice(max(0, c - radius_cells), c + radius_cells + 1))
    m = lambda a: float(np.nanmean(a[sl]))
    lc = {int(code): float(g["lc_frac"][i][sl].mean()) for i, code in enumerate(g["lc_codes"])}
    factors = {k: m(fg[k]) for k in FACTORS}
    lon, lat = rc_to_lonlat(r, c)
    return dict(lon=lon, lat=lat, score=sum(weights[k] * factors[k] for k in FACTORS), factors=factors,
                elevation_m=m(g["elev_mean"]), slope_deg=m(g["slope_mean"]), hand_m=m(g["hand_m"]),
                dist_large_water_m=m(g["dist_large_m"]), dist_any_water_m=m(g["dist_any_m"]), water_ha_5km=m(g["water_ha_5km"]),
                water_frac=m(g["water_frac"]), land_cover={LC_CLASSES[k]: v for k, v in lc.items()}, land_cover_codes=lc,
                climate=dict(delta_c=m(fg["_detail"]["climate"]["delta_c"]), hot_share=m(fg["_detail"]["climate"]["hot_share"])))


def classify(score):
    cfg = ds.reference("suitability_weights")["score_classes"]
    return "High" if score >= cfg["high"] else "Moderate" if score >= cfg["moderate"] else "Low"


def top_candidates(surf: np.ndarray, n=10, sep_km=5.0, exclude=None):
    N = GRID_N
    s = surf.copy()
    if exclude:
        for (r0, c0) in exclude:
            _suppress(s, r0, c0, sep_km)
    out = []
    for _ in range(n):
        if not np.isfinite(s).any():
            break
        idx = np.nanargmax(s)
        r, c = divmod(int(idx), N)
        out.append((r, c, float(s[r, c])))
        _suppress(s, r, c, sep_km)
    return out


def _suppress(s, r, c, sep_km):
    N = GRID_N
    cell_km = 0.2655
    rad = int(sep_km / cell_km)
    r0, r1, c0, c1 = max(0, r - rad), min(N, r + rad + 1), max(0, c - rad), min(N, c + rad + 1)
    rr, cc = np.ogrid[r0:r1, c0:c1]
    m = (rr - r) ** 2 + (cc - c) ** 2 <= rad * rad
    sub = s[r0:r1, c0:c1]
    sub[m] = np.nan


def settings_hash(*parts) -> str:
    return hashlib.md5(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()[:12]


SECTOR_NAMES = [["North-West", "North", "North-East"], ["West", "Central (Hyderabad core)", "East"], ["South-West", "South", "South-East"]]


def sector_stats(score, fg):
    """3x3 analysis sectors (grid divisions, not administrative boundaries)."""
    N = GRID_N; step = N // 3
    out = []
    g = ds.grid()
    for i in range(3):
        for j in range(3):
            sl = (slice(i * step, N if i == 2 else (i + 1) * step), slice(j * step, N if j == 2 else (j + 1) * step))
            w = (TILE["west"] + j / 3, TILE["north"] - (i + 1) / 3, TILE["west"] + (j + 1) / 3, TILE["north"] - i / 3)
            out.append(dict(id=f"S{i}{j}", name=SECTOR_NAMES[i][j], bbox=[round(x, 5) for x in w],
                            score=float(np.nanmean(score[sl])), score_p90=float(np.nanpercentile(score[sl], 90)),
                            factors={k: float(fg[k][sl].mean()) for k in FACTORS},
                            built_up=float(g["lc_frac"][list(g["lc_codes"]).index(50)][sl].mean() * 100),
                            cropland=float(g["lc_frac"][list(g["lc_codes"]).index(40)][sl].mean() * 100),
                            tree=float(g["lc_frac"][list(g["lc_codes"]).index(10)][sl].mean() * 100),
                            water=float(g["water_frac"][sl].mean() * 100),
                            elev=float(g["elev_mean"][sl].mean()), slope=float(g["slope_mean"][sl].mean())))
    return out
