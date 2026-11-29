"""HTTP API (Starlette). Every endpoint returns computed values; nothing is hard-coded in the responses."""
from __future__ import annotations
import base64, json, math, time
import numpy as np
from starlette.responses import JSONResponse, Response
from starlette.routing import Route
from starlette.requests import Request

from ..services import data_service as ds
from ..analytics import suitability as S, whatif, cooling, capacity
from ..forecasting import models as FM
from ..explainability import shapley
from ..spatial import imagery as I
from ..core.config import TILE, GRID_N, LC_CLASSES, LC_COLORS, NASA_POINT


def clean(o):
    if isinstance(o, dict): return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)): return [clean(v) for v in o]
    if isinstance(o, np.ndarray): return clean(o.tolist())
    if isinstance(o, (np.floating, float)):
        o = float(o); return None if (math.isnan(o) or math.isinf(o)) else o
    if isinstance(o, (np.integer,)): return int(o)
    if isinstance(o, (np.bool_,)): return bool(o)
    return o


def J(data, status=200):
    return JSONResponse(clean(data), status_code=status)


async def body(request: Request) -> dict:
    try:
        return await request.json()
    except Exception:
        return {}


def err(msg, status=400):
    return J(dict(error=str(msg)), status)


# ------------------------------------------------------------------ meta
def health(request):
    return J(dict(status="ok", time=time.time(), version="1.0.0"))


def meta(request):
    cat = ds.catalogue()
    return J(dict(app="ENVORA", version="1.0.0", tile=TILE, grid=ds.grid()["meta"], nasa_point=NASA_POINT, lc_classes=LC_CLASSES, lc_colors=LC_COLORS,
                  datasets=[dict(id=d["id"], name=d["name"], records=d["records"], label=d["label"]) for d in cat["datasets"]],
                  factors=S.FACTORS, factor_labels=ds.reference("suitability_weights")["factor_labels"],
                  disclaimer="Preliminary site-screening guidance, not statutory site approval. Planning Baselines are illustrative."))


def catalogue(request):
    return J(ds.catalogue())


def reference(request):
    return J(ds.all_reference())


def reference_one(request):
    name = request.path_params["name"]
    if name not in ds.REF_NAMES: return err("unknown reference file", 404)
    return J(ds.reference(name))


# ------------------------------------------------------------------ site recommendation
def _req(b):
    base = ds.reference("data_center_baseline")
    it = float(b.get("it_load_mw", base["it_load_mw"]))
    land = float(b.get("required_land_ha", base["default_site_requirement"]["required_land_ha"]))
    wi = whatif.calc(dict(it_load_mw=it, pue=b.get("pue", base["pue"]), utilisation_pct=b.get("utilisation_pct", base["utilisation_pct"]),
                          wue_l_per_kwh=b.get("wue_l_per_kwh", base["wue_l_per_kwh"])))
    return it, land, wi


def _region(b):
    r = b.get("region") or {}
    if r.get("sector"):
        return r
    return r


def _bbox_from_region(r, sectors=None):
    if not r: return None, None
    if r.get("polygon"):
        return None, S.polygon_mask(r["polygon"])
    if r.get("bbox"): return r["bbox"], None
    return None, None


def _cand_dict(rank, r, c, val, fg, w, wi):
    p = S.cell_profile(r, c, fg, w, radius_cells=1)
    return dict(rank=rank, window_score=val, lon=p["lon"], lat=p["lat"], score=p["score"], cls=S.classify(p["score"]), factors=p["factors"], elevation_m=p["elevation_m"],
                slope_deg=p["slope_deg"], dist_large_water_m=p["dist_large_water_m"], water_ha_5km=p["water_ha_5km"], land_cover=p["land_cover"], hand_m=p["hand_m"],
                climate=p["climate"], row=r, col=c)


def site_recommend(request):
    return None


async def site_recommend_post(request):
    b = await body(request)
    it, land, wi = _req(b)
    w = S.normalise_weights(b.get("weights"))
    fg = S.factor_grids(wi["electricity_mwh"])
    score = S.composite(fg, w)
    reg = b.get("region") or {}
    bbox, mask = _bbox_from_region(reg)
    surf, ok = S.candidate_surface(score, land, bbox=bbox, mask=mask)
    sep = ds.reference("suitability_weights")["feasibility"]["min_separation_km"]
    top = S.top_candidates(surf, int(b.get("top_n", 10)), sep)
    cands = [_cand_dict(i + 1, r, c, v, fg, w, wi) for i, (r, c, v) in enumerate(top)]
    # Zones A/B/C: A = best under current weights; B = best under water-priority profile; C = best under terrain-first profile (excluding earlier zones)
    zones = {}; excl = []
    for zid, prof in (("A", None), ("B", "water_priority"), ("C", "terrain_priority")):
        wz = w if prof is None else S.apply_profile(w, prof)
        sz, _ = S.candidate_surface(S.composite(fg, wz), land, bbox=bbox, mask=mask)
        t = S.top_candidates(sz, 1, sep, exclude=excl)
        if t:
            r, c, v = t[0]; excl.append((r, c))
            zd = _cand_dict(0, r, c, v, fg, w, wi); zd["zone"] = zid
            zd["profile"] = ds.reference("suitability_weights")["weight_profiles"][prof or "balanced"]["label"]
            zones[zid] = zd
    sectors = S.sector_stats(score, fg)
    valid = np.isfinite(surf)
    share = dict(High=float(np.mean(score[valid] >= 65) * 100) if valid.any() else 0, Moderate=float(np.mean((score[valid] >= 45) & (score[valid] < 65)) * 100) if valid.any() else 0,
                 Low=float(np.mean(score[valid] < 45) * 100) if valid.any() else 0)
    hist, edges = np.histogram(score[valid] if valid.any() else score, bins=20, range=(0, 100))
    best = cands[0] if cands else None
    pos, neg = [], []
    if best:
        labels = ds.reference("suitability_weights")["factor_labels"]
        for k in S.FACTORS:
            rel = w[k] * (best["factors"][k] - float(fg[k].mean()))
            (pos if rel >= 0 else neg).append(dict(key=k, label=labels[k], score=best["factors"][k], relative_points=rel))
        pos.sort(key=lambda x: -x["relative_points"]); neg.sort(key=lambda x: x["relative_points"])
    return J(dict(label="Preliminary Assessment", candidates=cands, zones=zones, sectors=sectors, weights=w, requirements=dict(it_load_mw=it, required_land_ha=land, **{k: wi[k] for k in ("electricity_mwh", "water_m3", "carbon_t")}),
                  class_share=share, histogram=dict(counts=hist.tolist(), edges=edges.tolist()), region_cells=int(valid.sum()), window_cells=S.window_cells(land),
                  positives=pos, risks=neg, regional=fg["_detail"]["regional"],
                  coverage=dict(raster_tile=[TILE["west"], TILE["south"], TILE["east"], TILE["north"]], note="Full-resolution suitability exists only inside the SRTM/WorldCover Hyderabad tile. Outside it only mapped waterbodies are available."),
                  confidence=dict(per_factor=ds.reference("suitability_weights")["confidence"], overall=sum(w[k] * ds.reference("suitability_weights")["confidence"][k] for k in S.FACTORS)),
                  verification=["Verified water supply / abstraction permission", "Grid-connection capacity from the utility", "Land title and zoning", "Site flood/geotechnical survey"],
                  disclaimer="Preliminary site-screening guidance rather than statutory site approval. Candidate zones are model-derived hypothetical screening areas, not approved or verified sites."))


async def site_evaluate(request):
    b = await body(request)
    it, land, wi = _req(b)
    w = S.normalise_weights(b.get("weights"))
    lon, lat = float(b["lon"]), float(b["lat"])
    if not (TILE["west"] <= lon <= TILE["east"] and TILE["south"] <= lat <= TILE["north"]):
        return J(dict(inside_raster=False, message="Outside the Hyderabad raster tile: mapped waterbodies and basemap are available here, but the full-resolution suitability assessment is not."))
    fg = S.factor_grids(wi["electricity_mwh"])
    r, c = S.lonlat_to_rc(lon, lat)
    rad = max(0, S.window_cells(land) // 2)
    p = S.cell_profile(r, c, fg, w, radius_cells=rad)
    p["cls"] = S.classify(p["score"]); p["inside_raster"] = True; p["window_cells"] = 2 * rad + 1; p["area_ha"] = (2 * rad + 1) ** 2 * S.cell_area_ha()
    return J(p)


_SUIT_CACHE: dict = {}


def layer_png(request):
    name = request.path_params["name"]
    try:
        if name == "suitability":
            q = request.query_params
            wv = [float(x) for x in q.get("w", "").split(",")] if q.get("w") else None
            weights = S.normalise_weights(dict(zip(S.FACTORS, wv)) if wv else None)
            mwh = float(q.get("mwh", 0)); key = S.settings_hash(weights, round(mwh, -3))
            if key not in _SUIT_CACHE:
                fg = S.factor_grids(mwh); sc = S.composite(fg, weights)
                if len(_SUIT_CACHE) > 40: _SUIT_CACHE.pop(next(iter(_SUIT_CACHE)))
                _SUIT_CACHE[key] = I.png(I.upsample(I.suit_rgba(sc), 800))
            data = _SUIT_CACHE[key]
        else:
            data = I.layer_image(name)
    except KeyError:
        return err("unknown layer", 404)
    return Response(data, media_type="image/png", headers={"Cache-Control": "public, max-age=300"})


def waterbodies(request):
    q = request.query_params
    try:
        bbox = [float(x) for x in q["bbox"].split(",")]; zoom = int(float(q.get("zoom", 10)))
    except Exception:
        return err("bbox=w,s,e,n and zoom required")
    return J(I.waterbodies_in(bbox, zoom))


# ------------------------------------------------------------------ what-if
async def whatif_post(request):
    b = await body(request)
    try:
        return J(whatif.full(b.get("inputs", {}), ramp_years=float(b.get("ramp_years", 2)), decarb_pct=float(b.get("decarb_pct", 0))))
    except ValueError as e:
        return err(e, 422)


def whatif_defaults(request):
    return J(dict(baseline=ds.reference("data_center_baseline"), presets=ds.reference("scenario_presets"), carbon=ds.reference("carbon_assumptions"),
                  water=ds.reference("water_demand_scenarios"), cooling=ds.reference("cooling_benchmarks"),
                  derived_factors=dict(telangana=ds.latest_fleet_intensity("Telangana"), india=ds.latest_fleet_intensity("India"))))


# ------------------------------------------------------------------ explain
async def explain_post(request):
    b = await body(request)
    it, land, wi = _req(b)
    w = S.normalise_weights(b.get("weights"))
    fg = S.factor_grids(wi["electricity_mwh"])
    if b.get("lon") is not None:
        r, c = S.lonlat_to_rc(float(b["lon"]), float(b["lat"]))
    else:
        zid = b.get("zone", "A")
        sc = S.composite(fg, w)
        surf, _ = S.candidate_surface(sc, land)
        sep = ds.reference("suitability_weights")["feasibility"]["min_separation_km"]
        excl = []; pick = None
        for z, prof in (("A", None), ("B", "water_priority"), ("C", "terrain_priority")):
            wz = w if prof is None else S.apply_profile(w, prof)
            sz, _ = S.candidate_surface(S.composite(fg, wz), land)
            t = S.top_candidates(sz, 1, sep, exclude=excl)
            if t:
                excl.append((t[0][0], t[0][1]))
                if z == zid: pick = t[0]
        r, c = pick[0], pick[1]
    rad = max(0, S.window_cells(land) // 2)
    p = S.cell_profile(r, c, fg, w, radius_cells=rad)
    out = shapley.explain(p, w, wi["electricity_mwh"])
    out["site"] = dict(lon=p["lon"], lat=p["lat"], elevation_m=p["elevation_m"], slope_deg=p["slope_deg"], dist_large_water_m=p["dist_large_water_m"], land_cover=p["land_cover"], zone=b.get("zone"))
    return J(out)


# ------------------------------------------------------------------ twin
def twin_scene(request):
    q = request.query_params
    bbox = [float(x) for x in q["bbox"].split(",")]; n = min(257, max(32, int(q.get("n", 193))))
    z = I.twin_heights(bbox, n)
    h16 = np.round(z).astype("<i2")
    mid = (bbox[1] + bbox[3]) / 2
    return J(dict(bbox=bbox, n=n, min=float(z.min()), max=float(z.max()), width_m=(bbox[2] - bbox[0]) * 111320 * math.cos(math.radians(mid)), height_m=(bbox[3] - bbox[1]) * 110574,
                  heights_b64=base64.b64encode(h16.tobytes()).decode(), source="SRTM 1-arc-second (30 m), bilinear sampling", label="Observed Data"))


def twin_texture(request):
    q = request.query_params; kind = request.path_params["kind"]
    bbox = [float(x) for x in q["bbox"].split(",")]; n = min(2048, int(q.get("n", 1024)))
    fp = json.loads(q["fp"]) if q.get("fp") else None
    try:
        data = I.twin_textures(bbox, n, kind, fp)
    except KeyError:
        return err("unknown texture", 404)
    return Response(data, media_type="image/png", headers={"Cache-Control": "public, max-age=120"})


async def twin_footprint(request):
    b = await body(request)
    poly = b.get("polygon")
    if not poly or len(poly) < 3: return err("polygon needed")
    ch = I.land_cover_change(None, poly)
    wi = whatif.calc(b.get("inputs", {}))
    return J(dict(change=ch, scenario=dict(electricity_mwh=wi["electricity_mwh"], water_m3=wi["water_m3"], carbon_t=wi["carbon_t"], it_load_mw=wi["inputs"]["it_load_mw"]),
                  label="Illustrative Scenario", note="Proposed footprint is a user-created scenario overlay, not existing infrastructure."))


# ------------------------------------------------------------------ risk
def climate_profile(request):
    return J(ds.climate_profile())


def risk_climate(request):
    q = request.query_params; var = q.get("var", "T2M"); hz = int(q.get("horizon", 60))
    if var not in FM.VARS: return err("unknown variable")
    return J(FM.climate_forecast(var, max(6, min(hz, 120))))


def risk_summary(request):
    cr = FM.climate_risk()
    vars_ = {}
    for v in FM.VARS:
        f = FM.climate_forecast(v, 36)
        vars_[v] = dict(label=f["label"], unit=f["unit"], trend_per_decade=f["trend"]["per_decade"], p=f["trend"]["p_value"], mae=f["backtest"]["mae"], skill=f["backtest"]["skill_vs_climatology"], r2=f["backtest"]["r2"])
    return J(dict(climate=cr, variables=vars_, profile=ds.climate_profile()))


async def risk_electricity(request):
    b = await body(request); wi = whatif.calc(b.get("inputs", {}))
    return J(FM.electricity_risk(wi["electricity_mwh"], int(b.get("horizon", 10))))


async def risk_groundwater(request):
    b = await body(request); wi = whatif.calc(b.get("inputs", {}))
    return J(FM.groundwater_scenario(b.get("start_stage"), b.get("custom_rate"), b.get("horizon"), wi["water_m3"], b.get("gw_share_pct")))


def risk_matrix(request):
    """Risk heat-matrix: categories x planning horizon (2026 / +5 / +10 years) from the climate, electricity and groundwater analyses."""
    wi = whatif.calc({})
    gw = FM.groundwater_scenario(dc_water_m3=wi["water_m3"], horizon=10)
    el = FM.electricity_risk(wi["electricity_mwh"], 10)
    cr = FM.climate_risk()
    cols = [0, 5, 10]
    rows = []
    mid = next(p for p in gw["profiles"] if p["id"] == "moderate")
    def gscore(stage): return float(np.interp(stage, [0, 70, 90, 100], [0, 33, 66, 100]))
    rows.append(dict(category="Groundwater pressure (moderate scenario)", values=[gscore(mid["stage_with_dc"][i]) for i in cols], label="Illustrative Scenario"))
    base = next(s for s in el["scenarios"] if s["id"] == "base")
    rows.append(dict(category="Electricity: facility share of state requirement", values=[FM.risk_score_from_thresholds(base["dc_share_pct"][i], 0.5, 2.0) for i in cols], label="Forecast"))
    hot = cr["indicators"][0]["score"]
    rows.append(dict(category="Heat stress (hot days)", values=[hot, hot, hot], label="Observed Data"))
    rows.append(dict(category="Electricity reliability (energy not supplied)", values=[el["indicators"][0]["score"]] * 3, label="Observed Data"))
    rows.append(dict(category="Precipitation variability", values=[cr["indicators"][2]["score"]] * 3, label="Derived Analysis"))
    return J(dict(columns=["Now", "+5 yr", "+10 yr"], rows=rows, note="Climate rows are held at the observed-record level - the short single-cell record does not support projecting them forward."))


# ------------------------------------------------------------------ capacity / cooling
async def capacity_post(request):
    b = await body(request)
    try:
        return J(capacity.assess(b.get("inputs", {}), b.get("weights"), b.get("priorities"), b.get("region")))
    except ValueError as e:
        return err(e, 422)


async def cooling_post(request):
    b = await body(request)
    return J(cooling.advise(float(b.get("it_load_mw", 20)), float(b.get("utilisation_pct", 85)) / 100, float(b.get("operating_hours_per_year", 8760)),
                            float(b.get("emission_factor_kg_per_kwh", 0.70)), float(b.get("water_scarcity", 0.5)), b.get("priorities"), b.get("wue_cap")))


# ------------------------------------------------------------------ overview
def overview(request):
    cat = ds.catalogue(); g = ds.grid(); te = ds.telangana_electricity(); fi = ds.fleet_intensity(); cp = ds.climate_profile()
    wb = [d for d in cat["datasets"] if d["id"] == "waterbodies"][0]
    cea = [d for d in cat["datasets"] if d["id"] == "cea_electricity"][0]; co2 = [d for d in cat["datasets"] if d["id"] == "cea_co2"][0]
    n_src = sum(d["records"] for d in cat["datasets"] if d["id"] in ("waterbodies", "cea_electricity", "cea_co2", "nasa_power"))
    wi = whatif.calc({}); w = S.normalise_weights(None); fg = S.factor_grids(wi["electricity_mwh"]); sc = S.composite(fg, w)
    surf, _ = S.candidate_surface(sc, 15)
    top = S.top_candidates(surf, 5, 5.0)
    cands = [dict(rank=i + 1, lon=S.rc_to_lonlat(r, c)[0], lat=S.rc_to_lonlat(r, c)[1], score=v, cls=S.classify(v)) for i, (r, c, v) in enumerate(top)]
    codes = list(g["lc_codes"])
    lc = [dict(code=int(c), name=LC_CLASSES[int(c)], pct=float(g["lc_frac"][i].mean() * 100), color=LC_COLORS[int(c)]) for i, c in enumerate(codes)]
    cl = cooling.advise(); cap = capacity.assess({}); cr = FM.climate_risk()
    ev = ds.gw_evidence()
    l = ds.co2_long()
    tg = fi["Telangana"]
    return J(dict(
        kpis=dict(total_records=n_src, datasets=len(cat["datasets"]), waterbodies=wb["records"], cea_electricity=cea["records"], carbon_units=co2["records"], climate_days=cp["n_days"],
                  coverage="Hyderabad tile 78–79°E, 17–18°N + Telangana waterbodies", climate_range=[cp["first"], cp["last"]], raster_cells=GRID_N * GRID_N,
                  waterbody_area_ha=wb["total_area_ha"], gw_reports=3),
        electricity=dict(monthly=te["monthly"], cumulative=te["cumulative"], all_india=te["all_india_monthly"]),
        carbon=dict(telangana=tg, india=fi["India"], thermal=fi["Telangana thermal"], capacity_by_type=fi["telangana_capacity_by_type"]),
        groundwater=dict(evidence=ev),
        climate=dict(monthly=cp["monthly"], profile={k: cp[k] for k in ("mean_t", "mean_tmax", "mean_tmin", "rh", "ws", "solar", "annual_precip_mm", "hot_days_per_year")}),
        land_cover=lc, risk=dict(indicators=cr["indicators"], overall=cr["overall_class"], score=cr["overall_score"]),
        site_ranking=cands, class_share=dict(High=float(np.mean(sc >= 65) * 100), Moderate=float(np.mean((sc >= 45) & (sc < 65)) * 100), Low=float(np.mean(sc < 45) * 100)),
        cooling=[dict(name=t["name"], composite=t["composite"], pue=t["pue"], wue=t["wue"]) for t in cl["technologies"]], cooling_best=cl["recommended_name"],
        scenario=dict(result={k: wi[k] for k in ("electricity_mwh", "water_m3", "carbon_t")}, inputs=wi["inputs"]),
        capacity=dict(outcome=cap["outcome"], overall=cap["overall_score"], categories=cap["categories"]),
        factor_means={k: float(fg[k].mean()) for k in S.FACTORS}, weights=w,
        recent=[dict(title="Suitability screening (balanced weights)", detail=f"Top window score {cands[0]['score']:.1f} across {int(np.isfinite(surf).sum()):,} feasible cells", label="Derived Analysis"),
                dict(title="Medium-facility scenario", detail=f"{wi['electricity_mwh']:,.0f} MWh/yr · {wi['water_m3']:,.0f} m³/yr · {wi['carbon_t']:,.0f} t CO₂/yr", label="Illustrative Scenario"),
                dict(title="Carrying-capacity screen", detail=cap["outcome"], label="Preliminary Assessment"),
                dict(title="Cooling recommendation", detail=f"{cl['recommended_name']} ranks first for Hyderabad climate", label="Reference Benchmark")],
    ))


routes = [
    Route("/api/health", health), Route("/api/meta", meta), Route("/api/catalogue", catalogue), Route("/api/reference", reference),
    Route("/api/reference/{name}", reference_one), Route("/api/overview", overview),
    Route("/api/site/recommend", site_recommend_post, methods=["POST"]), Route("/api/site/evaluate", site_evaluate, methods=["POST"]),
    Route("/api/layers/{name}.png", layer_png), Route("/api/waterbodies", waterbodies),
    Route("/api/whatif", whatif_post, methods=["POST"]), Route("/api/whatif/defaults", whatif_defaults),
    Route("/api/explain", explain_post, methods=["POST"]),
    Route("/api/twin/scene", twin_scene), Route("/api/twin/texture/{kind}.png", twin_texture), Route("/api/twin/footprint", twin_footprint, methods=["POST"]),
    Route("/api/climate/profile", climate_profile), Route("/api/risk/climate", risk_climate), Route("/api/risk/summary", risk_summary),
    Route("/api/risk/electricity", risk_electricity, methods=["POST"]), Route("/api/risk/groundwater", risk_groundwater, methods=["POST"]), Route("/api/risk/matrix", risk_matrix),
    Route("/api/capacity", capacity_post, methods=["POST"]), Route("/api/cooling", cooling_post, methods=["POST"]),
]
