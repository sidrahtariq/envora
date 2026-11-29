"""ENVORA data-processing pipeline.

Reads the supplied cleaned datasets from data/cleaned (never modified) and writes
application-generated analytical products to data/derived:

  grid.npz            400x400 analysis grid over the Hyderabad raster tile
  waterbodies.npz     compact vector store of all 48,192 Telangana waterbody polygons
  srtm_30m.npy        SRTM elevation (int16, nodata preserved)
  worldcover_10m.npy  ESA WorldCover codes (uint8, 0 = nodata preserved)
  catalogue.json      unified dataset catalogue / manifest with provenance
  groundwater_evidence.json  validated narrative figures from the CGWB yearbooks (page-referenced)

Run:  python -m backend.pipeline
"""
from __future__ import annotations
import json, re, sys, time, zipfile, hashlib
from datetime import datetime, timezone
import numpy as np
import pandas as pd
import tifffile
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

from backend.app.core.config import (SRC, DERIVED, MANIFESTS, TILE, GRID_N, LC_CLASSES, NASA_POINT)

PROCESSING_VERSION = "envora-pipeline-1.0"


def log(*a):
    print(f"[pipeline {time.strftime('%H:%M:%S')}]", *a, flush=True)


# ----------------------------------------------------------------------------- rasters
def load_rasters():
    log("reading SRTM + WorldCover rasters")
    srtm = tifffile.imread(SRC["srtm"])          # (3601,3601) int16, north-up
    wc = tifffile.imread(SRC["wc"])              # (12000,12000) uint8, north-up
    np.save(DERIVED / "srtm_30m.npy", srtm)
    np.save(DERIVED / "worldcover_10m.npy", wc)
    return srtm, wc


def slope_deg(dem: np.ndarray, lat0=17.5):
    """Slope in degrees from SRTM using central differences on a metric pixel size."""
    dy = 110574.0 / 3600.0
    dx = 111320.0 * np.cos(np.radians(lat0)) / 3600.0
    z = dem.astype("float32")
    gy, gx = np.gradient(z, dy, dx)       # axis0 = rows (north->south)
    return np.degrees(np.arctan(np.hypot(gx, gy))).astype("float32")


# ----------------------------------------------------------------------------- waterbodies
def build_waterbodies():
    log("parsing Telangana waterbody GeoJSON (this takes ~1 minute)")
    with zipfile.ZipFile(SRC["wb_zip"]) as z:
        name = [n for n in z.namelist() if n.endswith(".geojson")][0]
        with z.open(name) as fh:
            gj = json.load(fh)
    feats = gj["features"]
    log("features:", len(feats))
    ids, area_ha, lat, lon, names, lvl3, bbox = [], [], [], [], [], [], []
    ring_feat, ring_role, ring_off, coords = [], [], [0], []
    for fi, f in enumerate(feats):
        p = f["properties"]
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        ids.append(int(p.get("id", fi + 1)))
        area_ha.append(float(p.get("area_ha") or 0))
        lat.append(float(p.get("lat") or np.nan))
        lon.append(float(p.get("long") or np.nan))
        names.append(p.get("wetname") or "")
        lvl3.append(p.get("level_iii") or "")
        mn = np.array([1e9, 1e9]); mx = np.array([-1e9, -1e9])
        for poly in polys:
            for ri, ring in enumerate(poly):
                a = np.asarray(ring, dtype="float64")[:, :2]
                mn = np.minimum(mn, a.min(0)); mx = np.maximum(mx, a.max(0))
                coords.append(a)
                ring_feat.append(fi)
                ring_role.append(0 if ri == 0 else 1)
                ring_off.append(ring_off[-1] + len(a))
        bbox.append([mn[0], mn[1], mx[0], mx[1]])
    coords = np.concatenate(coords)
    np.savez_compressed(
        DERIVED / "waterbodies.npz",
        ids=np.array(ids), area_ha=np.array(area_ha), lat=np.array(lat), lon=np.array(lon),
        names=np.array(names), level_iii=np.array(lvl3), bbox=np.array(bbox),
        ring_feat=np.array(ring_feat, dtype="int32"), ring_role=np.array(ring_role, dtype="int8"),
        ring_off=np.array(ring_off, dtype="int64"), coords=coords.astype("float64"))
    log("waterbody vertices:", len(coords), "rings:", len(ring_feat))
    return dict(n=len(feats), vertices=int(len(coords)), area_ha=float(np.sum(area_ha)),
                bounds=[float(coords[:, 0].min()), float(coords[:, 1].min()),
                        float(coords[:, 0].max()), float(coords[:, 1].max())])


def rasterise_water(res=3600):
    """Rasterise waterbody polygons that intersect the tile on the SRTM grid (1/3600 deg)."""
    z = np.load(DERIVED / "waterbodies.npz", allow_pickle=False)
    bbox, area = z["bbox"], z["area_ha"]
    inside = np.where((bbox[:, 2] >= TILE["west"]) & (bbox[:, 0] <= TILE["east"]) &
                      (bbox[:, 3] >= TILE["south"]) & (bbox[:, 1] <= TILE["north"]))[0]
    sel = set(inside.tolist())
    img_any = Image.new("L", (res, res), 0)
    img_big = Image.new("L", (res, res), 0)
    da, db = ImageDraw.Draw(img_any), ImageDraw.Draw(img_big)
    off, coords = z["ring_off"], z["coords"]
    rf, rr = z["ring_feat"], z["ring_role"]
    # exterior rings first, then holes
    for role in (0, 1):
        for ri in np.where(rr == role)[0]:
            fi = rf[ri]
            if fi not in sel:
                continue
            c = coords[off[ri]:off[ri + 1]]
            px = ((c[:, 0] - TILE["west"]) * res).tolist()
            py = ((TILE["north"] - c[:, 1]) * res).tolist()
            pts = list(zip(px, py))
            if len(pts) < 3:
                continue
            v = 1 if role == 0 else 0
            da.polygon(pts, fill=v, outline=1 if role == 0 else None)
            if area[fi] >= 10.0:        # large waterbodies >= 10 ha
                db.polygon(pts, fill=v, outline=1 if role == 0 else None)
    return np.array(img_any, dtype=bool), np.array(img_big, dtype=bool), len(inside)


# ----------------------------------------------------------------------------- grid
def block_mean(a, k, valid=None):
    n = a.shape[0] // k
    b = a[: n * k, : n * k].reshape(n, k, n, k).astype("float64")
    return b.mean(axis=(1, 3))


def build_grid(srtm, wc):
    log("building 400x400 analysis grid")
    N, k_dem, k_wc = GRID_N, 9, 30
    dem = srtm[:3600, :3600]            # pixel centres at 78 + j/3600 -> cell c holds j in [9c, 9c+9)
    elev_mean = block_mean(dem, k_dem)
    b = dem.reshape(N, k_dem, N, k_dem)
    elev_min = b.min(axis=(1, 3)).astype("float32"); elev_max = b.max(axis=(1, 3)).astype("float32")
    sl = slope_deg(srtm)[:3600, :3600]
    slope_mean = block_mean(sl, k_dem).astype("float32")
    slope_p90 = np.percentile(sl.reshape(N, k_dem, N, k_dem).transpose(0, 2, 1, 3).reshape(N, N, -1), 90, axis=2).astype("float32")

    lc_codes = sorted(LC_CLASSES)
    w = wc.reshape(N, k_wc, N, k_wc)
    valid = (w != 0).sum(axis=(1, 3)).astype("float32")
    lc_frac = np.zeros((len(lc_codes), N, N), dtype="float32")
    for i, code in enumerate(lc_codes):
        lc_frac[i] = (w == code).sum(axis=(1, 3)) / float(k_wc * k_wc)

    mask_any, mask_big, nsel = rasterise_water()
    log("waterbody polygons intersecting tile:", nsel)
    water_frac = block_mean(mask_any[:3600, :3600], k_dem).astype("float32")
    # metric distance transforms (anisotropic pixel size at 17.5 N)
    sampling = (110574.0 / 3600.0, 111320.0 * np.cos(np.radians(17.5)) / 3600.0)
    log("distance transforms")
    d_any = ndi.distance_transform_edt(~mask_any, sampling=sampling)
    d_big, idx = ndi.distance_transform_edt(~mask_big, sampling=sampling, return_indices=True)
    dem_full = srtm[:3600, :3600].astype("float32")
    hand = dem_full - dem_full[idx[0][:3600, :3600], idx[1][:3600, :3600]]     # height above nearest large waterbody
    dist_any = block_mean(d_any[:3600, :3600], k_dem).astype("float32")
    dist_big = block_mean(d_big[:3600, :3600], k_dem).astype("float32")
    hand_c = block_mean(hand, k_dem).astype("float32")
    # waterbody area within ~5 km radius (ha) via box filter on cell water fraction
    cell_ha = (111320 * np.cos(np.radians(17.5)) / 400) * (110574 / 400) / 1e4
    r = 9  # +-9 cells ~ +-2.5 km -> ~5 km window
    dens = ndi.uniform_filter(water_frac.astype("float64"), size=2 * r + 1, mode="nearest") * ((2 * r + 1) ** 2) * cell_ha
    np.savez_compressed(
        DERIVED / "grid.npz",
        elev_mean=elev_mean.astype("float32"), elev_min=elev_min, elev_max=elev_max,
        slope_mean=slope_mean, slope_p90=slope_p90,
        lc_codes=np.array(lc_codes), lc_frac=lc_frac, valid=valid,
        water_frac=water_frac, dist_any_m=dist_any, dist_large_m=dist_big, hand_m=hand_c,
        water_ha_5km=dens.astype("float32"),
        meta=np.array(json.dumps(dict(n=N, west=TILE["west"], north=TILE["north"], cell_deg=1 / N,
                                      cell_ha=cell_ha, waterbodies_in_tile=nsel))))
    return dict(waterbodies_in_tile=nsel, cell_ha=cell_ha,
                elev=[float(elev_mean.min()), float(elev_mean.max())],
                lc_pixels={int(c): int((wc == c).sum()) for c in lc_codes})


# ----------------------------------------------------------------------------- groundwater evidence
def groundwater_evidence():
    """Extract numeric statements from CGWB yearbook text with report + PDF page references.
    Only sentences that are verbatim in the extracted text are used; nothing is inferred."""
    inv = pd.read_csv(SRC["gw_dir"] / "groundwater_report_inventory.csv")
    items = []
    pats = [
        (r"(net annual ground ?water availability is about \d+ MCM)", "Net annual groundwater availability"),
        (r"(current annual (?:round )?ground ?water extraction for all uses is ?\d+ MCM \([^)]*\))", "Annual groundwater extraction (all uses)"),
        (r"(overall Stage of Ground ?water Extraction ranges from \d+ ?% \([^)]+\) to \d+ ?% \([^)]+\))", "Stage of groundwater extraction (district range)"),
        (r"(Annual Ground Water Extraction is [\d.]+ BCM and Stage of Ground Water Extraction is [\d.]+ ?%)", "State stage of extraction"),
        (r"(Total Annual Groundwater recharge of the State has been assessed as [\d.]+ BCM and Annual Extractable Ground Water Resource as [\d.]+ BCM)", "Annual recharge and extractable resource"),
        (r"(Out of \d+ (?:assessment units \(Mandals\)|mandals), \d+ (?:units \([\d.]+ ?%\)|mandals) (?:have been categori[sz]ed as|fall under)[^.]*?(?:safe|Safe)(?: category|\u2019)?)", "Mandal categorisation"),
    ]
    for _, row in inv.iterrows():
        txt = (SRC["gw_dir"] / row["source_pdf"].replace(".pdf", "_extracted_text.txt")).read_text(errors="ignore")
        pages = re.split(r"===== PDF PAGE (\d+) =====", txt)
        for i in range(1, len(pages), 2):
            pno, body = int(pages[i]), re.sub(r"\s+", " ", pages[i + 1])
            for rx, label in pats:
                for m in re.finditer(rx, body, flags=re.I):
                    s = re.sub(r"\s+", " ", m.group(1)).strip()
                    if len(s) > 400:
                        continue
                    items.append(dict(report_year=row["report_year"], source_pdf=row["source_pdf"], pdf_page=pno,
                                      indicator=label, statement=s))
    # de-duplicate
    seen, out = set(), []
    for it in items:
        k = (it["report_year"], it["indicator"], it["statement"][:80])
        if k not in seen:
            seen.add(k); out.append(it)
    return out


# ----------------------------------------------------------------------------- catalogue
def build_catalogue(extra):
    log("building catalogue")
    nasa = pd.read_csv(SRC["nasa"])
    elec = pd.read_csv(SRC["elec"])
    co2 = pd.read_csv(SRC["co2_wide"]); co2b = pd.read_csv(SRC["co2_pkgB"])
    wbcsv = pd.read_csv(SRC["wb_csv"])
    gw = pd.read_csv(SRC["gw_dir"] / "groundwater_report_inventory.csv")
    pkg_diff = int((co2.shape != co2b.shape))
    cat = [
        dict(id="waterbodies", name="Telangana Waterbody Dataset", source="NRSC/SAC wetland & waterbody layer (hydrological layer)",
             files=["water_bodies/telangana_water_bodies_clean.gpkg", "..._geojson.zip", "..._attributes.csv"],
             format="GeoPackage (EPSG:7755) / GeoJSON (EPSG:4326) / CSV", records=int(len(wbcsv)), date_range="Not stated in source",
             coverage="Telangana state (lon %.2f-%.2f, lat %.2f-%.2f)" % tuple(
                 [extra["wb"]["bounds"][0], extra["wb"]["bounds"][2], extra["wb"]["bounds"][1], extra["wb"]["bounds"][3]]),
             units="area_ha, area_km2, WGS84 degrees", total_area_ha=float(wbcsv["area_ha"].sum()),
             limitations="Maps wetlands/waterbodies only; not groundwater availability, withdrawal permissions or supply capacity.",
             used_by=["site", "twin", "capacity", "overview"], label="Observed Data"),
        dict(id="cea_electricity", name="CEA Power Supply Position (energy)", source="Central Electricity Authority monthly reports (7 PDFs)",
             files=["electricity_supply/electricity_supply_clean.csv", "telangana_..._clean.csv", "all_india_..._clean.csv"],
             format="CSV", records=int(len(elec)), date_range=f"{elec.report_month.min()} to {elec.report_month.max()} (7 report months; gaps not interpolated)",
             coverage="States/utilities, regions, All India", units="MU (million units); pct as printed",
             limitations="State/region statistics - not facility-level spare capacity. Monthly and cumulative-YTD records are kept strictly separate.",
             used_by=["risk", "capacity", "site", "overview"], label="Observed Data"),
        dict(id="cea_co2", name="CEA CO2 Baseline Database v22.0", source="Central Electricity Authority",
             files=["carbon_emissions/carbon_emissions_clean_wide.csv", "..._long.csv", "climate_terrain/CEA_Main_Data_clean.csv"],
             format="CSV/XLSX", records=int(len(co2)), date_range="FY 2017-18 to FY 2025-26", coverage="India plant/unit level",
             units="t CO2, GWh, t CO2/MWh", limitations="Plant/unit generation and emissions; not emissions of a proposed data centre. Two package versions are retained (package A: %d x %d; package B: %d x %d) and are not merged." % (co2.shape + co2b.shape),
             used_by=["whatif", "site", "capacity", "overview"], label="Observed Data"),
        dict(id="nasa_power", name="NASA POWER Daily Climate", source="NASA POWER (MERRA-2 / CERES SYN1deg)", files=["climate_terrain/NASA_POWER_Hyderabad_daily_clean.csv"],
             format="CSV", records=int(len(nasa)), date_range=f"{nasa.DATE.min()} to {nasa.DATE.max()}",
             coverage="Single grid cell, lat 17.385 lon 78.4867 (0.5x0.625 deg MERRA-2 cell)",
             units="T2M/T2M_MAX/T2M_MIN degC; PRECTOTCORR mm/day; RH2M %; WS10M m/s; ALLSKY_SFC_SW_DWN kWh/m2/day",
             limitations="Regional Coverage Indicator: one grid cell, not a city-wide weather surface. Missing values (-999) kept blank.",
             used_by=["risk", "cooling", "site", "capacity"], label="Observed Data"),
        dict(id="srtm", name="SRTM Elevation (SRTMGL1, N17E078)", source="NASA/USGS SRTM", files=["climate_terrain/SRTMGL1_Hyderabad_region_30m_clean.tif"],
             format="GeoTIFF int16, EPSG:4326, 3601x3601 @ 1 arc-sec (~30 m)", records=3601 * 3601, date_range="2000 (SRTM mission)",
             coverage="lon 78-79E, lat 17-18N", units="metres", limitations="Surface elevation; no buildings or street geometry.",
             used_by=["site", "twin", "risk"], label="Observed Data"),
        dict(id="worldcover", name="ESA WorldCover 2021 v200", source="ESA WorldCover", files=["climate_terrain/ESA_WorldCover_2021_Hyderabad_region_10m_clean.tif"],
             format="GeoTIFF uint8, EPSG:4326, 12000x12000 @ ~10 m", records=12000 * 12000, date_range="2021", coverage="lon 78-79E, lat 17-18N",
             units="class codes (10,20,30,40,50,60,80); 0 = nodata", limitations="2021 vintage; original codes preserved.",
             used_by=["site", "twin", "capacity"], label="Observed Data"),
        dict(id="cgwb", name="CGWB Telangana Ground Water Year Books", source="Central Ground Water Board", files=["groundwater_reference_reports/original_pdfs/*.pdf"],
             format="PDF + page-separated text", records=int(gw.pages.sum()), date_range="2022-23, 2023-24, 2024-25", coverage="Telangana state / districts",
             units="MCM, BCM, %, m bgl", limitations="Tables/maps NOT converted to structured well-level data. Only validated narrative statements are quoted, with page references.",
             used_by=["capacity", "risk"], label="Observed Data"),
        dict(id="reference", name="ENVORA static reference layer", source="Built-in planning baselines (data/reference/*.json)",
             files=[f"reference/{n}.json" for n in ["data_center_baseline", "scenario_presets", "cooling_benchmarks", "suitability_weights", "environmental_risk_profiles", "power_demand_scenarios", "water_demand_scenarios", "carbon_assumptions"]],
             format="JSON", records=8, date_range="2026", coverage="Generic planning values", units="see each file",
             limitations="Illustrative planning inputs - not measured values or vendor specifications.", used_by=["all"], label="Planning Baseline"),
    ]
    out = dict(generated=datetime.now(timezone.utc).isoformat(), processing_version=PROCESSING_VERSION,
               alignment=dict(
                   method="SRTM (1 arc-second, pixel-is-point) is block-averaged 9x9 and WorldCover (10 m) is class-fractioned over 30x30 pixels onto a common 400x400 grid (cell = 0.0025 deg, ~0.27 km). No interpolation; each source pixel belongs to exactly one cell. Nodata (WorldCover 0) is excluded from fractions; SRTM contains no nodata pixels in this tile.",
                   crs="EPSG:4326", grid_bounds=[TILE["west"], TILE["south"], TILE["east"], TILE["north"]]),
               datasets=cat, derived=extra)
    (MANIFESTS / "dataset_manifest.json").write_text(json.dumps(out, indent=2, default=str))
    (DERIVED / "catalogue.json").write_text(json.dumps(out, indent=2, default=str))
    return out


def main():
    DERIVED.mkdir(parents=True, exist_ok=True); MANIFESTS.mkdir(parents=True, exist_ok=True)
    srtm, wc = load_rasters()
    wb = build_waterbodies()
    g = build_grid(srtm, wc)
    ev = groundwater_evidence()
    (DERIVED / "groundwater_evidence.json").write_text(json.dumps(ev, indent=2))
    log("groundwater evidence items:", len(ev))
    build_catalogue(dict(wb=wb, grid=g, groundwater_evidence_items=len(ev)))
    log("done")


if __name__ == "__main__":
    sys.exit(main())
