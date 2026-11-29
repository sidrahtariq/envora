"""Explainable AI (Feature 3).

Two complementary, genuinely computed explanations:
 1. Exact additive factor contributions of the transparent weighted model:  contribution_k = w_k * (s_k - mean_region(s_k)).
 2. Exact interventional Shapley values for a trained gradient-boosting surrogate (HistGradientBoostingRegressor)
    over 12 raw geospatial features, enumerating all 2^12 coalitions against a background sample (no approximation).
    Efficiency is verified: sum(phi) == f(x) - E[f(background)].
"""
from __future__ import annotations
import itertools, math
from functools import lru_cache
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import r2_score, mean_absolute_error

from ..services import data_service as ds
from ..analytics import suitability as S
from ..core.config import GRID_N, LC_CLASSES

FEATURES = [("elev", "Elevation (m)", "terrain→climate"), ("slope", "Mean slope (°)", "terrain"), ("hand", "Height above nearest large waterbody (m)", "terrain"),
            ("dist_w", "Distance to large waterbody (km)", "water"), ("water5", "Waterbody area within ~5 km (ha)", "water"),
            ("f_tree", "Tree-cover fraction", "land_cover"), ("f_shrub", "Shrubland fraction", "land_cover"), ("f_grass", "Grassland fraction", "land_cover"),
            ("f_crop", "Cropland fraction", "land_cover"), ("f_built", "Built-up fraction", "land_cover"), ("f_bare", "Bare/sparse fraction", "land_cover"),
            ("f_water", "Open-water fraction", "land_cover")]
GROUP_OF = {"elev": "climate", "slope": "terrain", "hand": "terrain", "dist_w": "water", "water5": "water"}
NF = len(FEATURES)


def feature_matrix():
    g = ds.grid(); idx = {int(c): i for i, c in enumerate(g["lc_codes"])}
    hand = np.where(g["dist_large_m"] <= 3000, np.clip(g["hand_m"], -30, 60), 60.0)
    cols = [g["elev_mean"], g["slope_mean"], hand, np.minimum(g["dist_large_m"], 20000) / 1000, np.maximum(g["water_ha_5km"], 0),
            g["lc_frac"][idx[10]], g["lc_frac"][idx[20]], g["lc_frac"][idx[30]], g["lc_frac"][idx[40]], g["lc_frac"][idx[50]], g["lc_frac"][idx[60]], g["lc_frac"][idx[80]]]
    return np.stack([c.reshape(-1) for c in cols], axis=1).astype("float64")


_MODEL_CACHE: dict = {}


def trained_model(score: np.ndarray, key: str):
    if key in _MODEL_CACHE:
        return _MODEL_CACHE[key]
    X = feature_matrix(); y = score.reshape(-1)
    rows = np.arange(GRID_N * GRID_N) // GRID_N
    train_pool = np.where(rows < int(GRID_N * 0.7))[0]          # spatial block split: north 70% train, south 30% hold-out
    test_pool = np.where(rows >= int(GRID_N * 0.7))[0]
    rng = np.random.default_rng(42)
    tr = rng.choice(train_pool, 8000, replace=False); te = rng.choice(test_pool, 3000, replace=False)
    m = HistGradientBoostingRegressor(max_iter=160, learning_rate=0.1, max_depth=5, random_state=0)
    m.fit(X[tr], y[tr])
    pred = m.predict(X[te])
    bg = X[rng.choice(len(X), 48, replace=False)]
    out = dict(model=m, background=bg, r2=float(r2_score(y[te], pred)), mae=float(mean_absolute_error(y[te], pred)),
               n_train=int(len(tr)), n_test=int(len(te)), mean_pred=float(m.predict(bg).mean()))
    if len(_MODEL_CACHE) > 12:
        _MODEL_CACHE.pop(next(iter(_MODEL_CACHE)))
    _MODEL_CACHE[key] = out
    return out


@lru_cache(maxsize=1)
def _masks():
    masks = np.array([[(i >> j) & 1 for j in range(NF)] for i in range(1 << NF)], dtype=bool)
    # Shapley weights |S|!(n-|S|-1)!/n!
    return masks


def exact_shapley(model, x: np.ndarray, bg: np.ndarray):
    masks = _masks(); nb = len(bg)
    # build coalition inputs: features in S from x, others from background rows
    X = np.where(masks[:, None, :], x[None, None, :], bg[None, :, :])        # (4096, nb, NF)
    v = model.predict(X.reshape(-1, NF)).reshape(len(masks), nb).mean(axis=1)
    sizes = masks.sum(1); fact = [math.factorial(i) for i in range(NF + 1)]
    phi = np.zeros(NF)
    pw = np.array([fact[s] * fact[NF - s - 1] / fact[NF] if s < NF else 0 for s in range(NF + 1)])
    ids = np.arange(len(masks))
    for i in range(NF):
        without = ids[~masks[:, i]]; with_ = without | (1 << i)
        phi[i] = np.sum(pw[sizes[without]] * (v[with_] - v[without]))
    return phi, float(v[0]), float(v[-1])


def explain(profile: dict, weights: dict, facility_mwh: float = 0.0) -> dict:
    fg = S.factor_grids(facility_mwh)
    w = S.normalise_weights(weights)
    score = S.composite(fg, w)
    labels = ds.reference("suitability_weights")["factor_labels"]
    f = profile["factors"]
    mean_f = {k: float(fg[k].mean()) for k in S.FACTORS}
    contrib = []
    for k in S.FACTORS:
        pts = w[k] * f[k]; rel = w[k] * (f[k] - mean_f[k])
        contrib.append(dict(key=k, label=labels[k], weight=w[k], score=f[k], region_mean_score=mean_f[k], points=pts, relative_points=rel,
                            max_points=w[k] * 100, direction="positive" if rel >= 0 else "negative"))
    total = sum(c["points"] for c in contrib)
    # --- surrogate + exact Shapley
    key = S.settings_hash(w, round(facility_mwh, -3))
    tm = trained_model(score, key)
    r, c = S.lonlat_to_rc(profile["lon"], profile["lat"])
    X = feature_matrix(); x = X[r * GRID_N + c]
    phi, v0, vf = exact_shapley(tm["model"], x, tm["background"])
    fx = float(tm["model"].predict(x[None, :])[0])
    feats = []
    for (fk, fl, grp), val, ph in zip(FEATURES, x, phi):
        feats.append(dict(key=fk, label=fl, value=float(val), shap=float(ph), group=GROUP_OF.get(fk, "land_cover")))
    group_phi = {}
    for ft in feats:
        group_phi[ft["group"]] = group_phi.get(ft["group"], 0) + ft["shap"]
    # --- risk contributions
    risks = risk_factors(profile, f)
    # --- text explanations from actual values
    text = explanation_text(profile, f, mean_f, w, risks)
    srcs = [dict(factor="Land cover", source="ESA WorldCover 2021 (10 m)", label="Observed Data"),
            dict(factor="Terrain", source="SRTM 1-arc-second", label="Observed Data"),
            dict(factor="Climate", source="NASA POWER daily (single grid cell), lapse-rate adjusted for elevation", label="Derived Analysis"),
            dict(factor="Water context", source="Telangana waterbody layer + CGWB Year Books (regional narrative)", label="Observed Data"),
            dict(factor="Electricity context", source="CEA Power Supply Position (state-level)", label="Regional Coverage Indicator"),
            dict(factor="Carbon context", source="CEA CO2 Baseline v22 (listed units)", label="Derived Analysis"),
            dict(factor="Weights", source="data/reference/suitability_weights.json", label="Planning Baseline")]
    conf = ds.reference("suitability_weights")["confidence"]
    overall_conf = sum(w[k] * conf[k] for k in S.FACTORS)
    return dict(score=profile["score"], score_class=S.classify(profile["score"]), contributions=contrib, total_points=total,
                shap=dict(base_value=v0, prediction=fx, features=feats, group_totals=group_phi, additivity_residual=float(fx - v0 - phi.sum()),
                          surrogate_r2_spatial_holdout=tm["r2"], surrogate_mae=tm["mae"], n_train=tm["n_train"], n_test=tm["n_test"],
                          model="HistGradientBoostingRegressor (160 iterations, depth 5) trained to reproduce the weighted suitability score from 12 raw features",
                          method="Exact interventional Shapley values (all 4,096 coalitions, 48-cell background); sum(phi) + base = model prediction"),
                risks=risks, text=text, sources=srcs, confidence=dict(overall=overall_conf, per_factor=conf,
                                                                       level="High" if overall_conf > 0.75 else "Moderate" if overall_conf > 0.5 else "Limited"),
                missing=["Verified local water supply / abstraction permission", "Utility grid-connection capacity at the site", "District-level groundwater tables (PDF tables not machine-readable)",
                         "Site-specific hydrology, geotechnical and land-title data", "Building / infrastructure footprints for the candidate (OpenStreetMap overlay in Digital Twin when online)"],
                radar=dict(axes=[labels[k] for k in S.FACTORS], site=[f[k] for k in S.FACTORS], region_mean=[mean_f[k] for k in S.FACTORS]),
                weights=w, label="Model Estimate")


def risk_factors(p, f):
    risks = []
    slope = p["slope_deg"]; hand = p["hand_m"]; dist = p["dist_large_water_m"]
    risks.append(dict(key="heat", label="Heat stress (hot days after lapse-rate adjustment)", value=p["climate"]["hot_share"] * 365.25, unit="days/yr ≥35 °C", risk=float(np.clip(p["climate"]["hot_share"] / 0.5 * 100, 0, 100))))
    risks.append(dict(key="flood", label="Low-lying near large waterbody (HAND proxy)", value=hand, unit="m above nearest large water" if dist <= 3000 else "m (water > 3 km away)",
                      risk=float(np.clip(100 - float(np.interp(hand, [0, 3, 8, 15, 30], [0, 20, 60, 90, 100])), 0, 100)) if dist <= 3000 else 0.0))
    risks.append(dict(key="slope", label="Terrain slope", value=slope, unit="°", risk=float(np.clip(100 - float(np.interp(slope, [0, 2, 5, 10, 20], [100, 100, 60, 15, 0])), 0, 100))))
    risks.append(dict(key="land", label="Land conversion constraint (tree/crop/built-up)", value=(p["land_cover_codes"][10] + p["land_cover_codes"][40] + p["land_cover_codes"][50]) * 100, unit="% of area",
                      risk=float(np.clip(100 - f["land_cover"], 0, 100))))
    risks.append(dict(key="water_stress", label="Regional groundwater stress context", value=94, unit="% stage of extraction (Hyderabad district)", risk=75.0))
    risks.append(dict(key="carbon", label="Grid carbon intensity context", value=ds.latest_fleet_intensity("Telangana")["t_per_mwh"], unit="t CO₂/MWh", risk=float(np.clip(100 - f["carbon"], 0, 100))))
    return risks


def explanation_text(p, f, mean_f, w, risks) -> list:
    L = []
    lc = p["land_cover"]; top = sorted(lc.items(), key=lambda kv: -kv[1])[:2]
    lcs = ", ".join(f"{k.lower()} {v*100:.0f}%" for k, v in top)
    L.append(dict(factor="Land cover", sentiment="positive" if f["land_cover"] >= 65 else "negative" if f["land_cover"] < 45 else "neutral",
                  text=f"Dominant WorldCover classes in the footprint window are {lcs}, giving a land-cover score of {f['land_cover']:.0f}/100. "
                       + ("Open or low-value vegetation keeps clearance and conversion constraints low." if f["land_cover"] >= 65 else "The mix implies conversion or clearance constraints that need verification.")))
    L.append(dict(factor="Terrain", sentiment="positive" if f["terrain"] >= 70 else "negative" if f["terrain"] < 45 else "neutral",
                  text=f"Mean slope is {p['slope_deg']:.1f}° at {p['elevation_m']:.0f} m elevation (SRTM), terrain score {f['terrain']:.0f}/100. "
                       + ("Gentle terrain is favourable for platform construction." if p["slope_deg"] < 4 else "Steeper terrain raises earthworks needs.")))
    hs = p["climate"]["hot_share"] * 365.25
    L.append(dict(factor="Climate", sentiment="positive" if f["climate"] >= 60 else "negative" if f["climate"] < 40 else "neutral",
                  text=f"Historical NASA POWER data adjusted to this elevation ({p['climate']['delta_c']:+.1f} °C vs the grid cell) gives about {hs:.0f} days/yr with Tmax ≥ 35 °C; climate score {f['climate']:.0f}/100. "
                       "Hot-season cooling demand will influence PUE and water use. This is a single-grid-cell indicator."))
    dw = p["dist_large_water_m"]
    L.append(dict(factor="Water context", sentiment="positive" if f["water"] >= 65 else "negative" if f["water"] < 40 else "neutral",
                  text=f"Nearest mapped waterbody ≥10 ha is {dw/1000:.1f} km away and about {p['water_ha_5km']:.0f} ha of mapped water lies within ~5 km (score {f['water']:.0f}/100, after a regional groundwater-stress adjustment). "
                       "Mapped waterbodies provide geographical context only; they do not establish available water supply."))
    L.append(dict(factor="Electricity context", sentiment="neutral", text=f"Telangana's reported energy not supplied is very low (CEA, 7 report months), giving a context score of {f['electricity']:.0f}/100. "
                       "Regional statistics do not confirm local grid-connection capacity."))
    L.append(dict(factor="Carbon context", sentiment="negative" if f["carbon"] < 40 else "neutral", text=f"The CEA-listed Telangana generating fleet emitted about {ds.latest_fleet_intensity('Telangana')['t_per_mwh']:.2f} t CO₂/MWh in FY {ds.latest_fleet_intensity('Telangana')['financial_year']}, "
                       f"so the carbon context score is {f['carbon']:.0f}/100. Contracting lower-carbon supply would change this."))
    return L
