"""Raster/vector rendering helpers: map overlays, 3D-twin textures and heightmaps, waterbody queries."""
from __future__ import annotations
import io, math
from functools import lru_cache
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

from ..services import data_service as ds
from ..core.config import TILE, GRID_N, LC_CLASSES, LC_COLORS

SCORE_STOPS = [(0, (240, 101, 101)), (35, (245, 130, 90)), (50, (245, 185, 66)), (62, (24, 185, 154)), (75, (41, 197, 232)), (100, (40, 123, 255))]
ELEV_STOPS = [(0, (12, 40, 80)), (0.25, (20, 100, 130)), (0.5, (60, 160, 130)), (0.75, (210, 190, 120)), (1, (245, 240, 225))]


def hex_rgb(h): h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def ramp(values, stops, vmin=None, vmax=None):
    xs = np.array([s[0] for s in stops], dtype=float); cols = np.array([s[1] for s in stops], dtype=float)
    v = np.asarray(values, dtype=float)
    if vmin is not None:
        v = (v - vmin) / (vmax - vmin)
    out = np.stack([np.interp(v, xs, cols[:, i]) for i in range(3)], axis=-1)
    return out.astype("uint8")


def png(arr_rgba: np.ndarray) -> bytes:
    buf = io.BytesIO(); Image.fromarray(arr_rgba, "RGBA").save(buf, "PNG", optimize=False, compress_level=3); return buf.getvalue()


def upsample(rgba, size):
    return np.array(Image.fromarray(rgba, "RGBA").resize((size, size), Image.BICUBIC))


def hillshade(z, dx, dy, az=315.0, alt=40.0, exag=1.5):
    gy, gx = np.gradient(z.astype("float64") * exag, dy, dx)
    slope = np.arctan(np.hypot(gx, gy)); aspect = np.arctan2(gy, -gx)
    azr, altr = np.radians(360 - az + 90), np.radians(alt)
    hs = np.sin(altr) * np.cos(slope) + np.cos(altr) * np.sin(slope) * np.cos(azr - aspect)
    return np.clip(hs, 0, 1)


@lru_cache(maxsize=1)
def _srtm_f():
    return np.asarray(ds.srtm(), dtype="float32")


def dem_window(bbox, n):
    """Bilinear sample of SRTM for bbox into n x n (north-up). SRTM pixel centres: lon=78+j/3600, lat=18-i/3600."""
    w, s, e, nn = bbox
    cols = (np.linspace(w, e, n) - 78.0) * 3600.0; rows = (18.0 - np.linspace(nn, s, n)) * 3600.0
    rr, cc = np.meshgrid(rows, cols, indexing="ij")
    return ndi.map_coordinates(_srtm_f(), [rr, cc], order=1, mode="nearest")


def wc_window(bbox, n):
    w, s, e, nn = bbox
    cols = np.clip(((np.linspace(w, e, n, endpoint=False) + (e - w) / n / 2 - 78.0) * 12000).astype(int), 0, 11999)
    rows = np.clip(((18.0 - (np.linspace(nn, s, n, endpoint=False) - (nn - s) / n / 2)) * 12000).astype(int), 0, 11999)
    return np.asarray(ds.worldcover()[np.ix_(rows, cols)])


def lc_rgba(codes, alpha=235):
    out = np.zeros(codes.shape + (4,), dtype="uint8")
    for c, h in LC_COLORS.items():
        m = codes == c; out[m, :3] = hex_rgb(h); out[m, 3] = alpha
    return out


# ------------------------------------------------------------------------------------ map overlays (whole tile)
@lru_cache(maxsize=64)
def layer_image(name: str, key: str = "", _payload=None) -> bytes:
    g = ds.grid()
    if name == "elevation":
        z = dem_window((TILE["west"], TILE["south"], TILE["east"], TILE["north"]), 1200)
        dy = 110574 / 1200; dx = 111320 * math.cos(math.radians(17.5)) / 1200
        hs = hillshade(z, dx, dy)
        col = ramp(z, ELEV_STOPS, 260, 720).astype("float")
        rgb = np.clip(col * (0.45 + 0.75 * hs[..., None]), 0, 255).astype("uint8")
        return png(np.dstack([rgb, np.full(z.shape, 235, "uint8")]))
    if name == "landcover":
        return png(lc_rgba(wc_window((TILE["west"], TILE["south"], TILE["east"], TILE["north"]), 1600), 225))
    if name == "slope":
        s = g["slope_mean"]; rgb = ramp(s, [(0, (24, 185, 154)), (3, (245, 185, 66)), (8, (240, 101, 101)), (20, (160, 40, 120))])
        return png(upsample(np.dstack([rgb, np.full(s.shape, 220, "uint8")]), 800))
    if name == "risk":
        r = risk_grid()
        rgb = ramp(r, [(0, (24, 185, 154)), (30, (245, 185, 66)), (55, (245, 130, 90)), (80, (240, 60, 80)), (100, (150, 20, 90))])
        a = np.clip(90 + r * 1.5, 90, 235).astype("uint8")
        return png(upsample(np.dstack([rgb, a]), 800))
    if name == "waterdensity":
        d = np.log10(1 + np.maximum(g["water_ha_5km"], 0)); rgb = ramp(d, [(0, (10, 40, 90)), (1.2, (30, 100, 200)), (2.2, (41, 197, 232)), (3.2, (230, 250, 255))])
        a = np.clip(40 + d * 70, 40, 235).astype("uint8")
        return png(upsample(np.dstack([rgb, a]), 800))
    raise KeyError(name)


def suit_rgba(score: np.ndarray, vmin=0, vmax=100):
    rgb = ramp(np.nan_to_num(score, nan=0), SCORE_STOPS)
    a = np.where(np.isnan(score), 0, np.clip(70 + (score) * 1.7, 70, 240)).astype("uint8")
    return np.dstack([rgb, a])


def risk_grid():
    """Composite environmental-risk surface (0-100): heat + low-lying flood proxy + slope + land constraint + regional groundwater."""
    from ..analytics import suitability as S
    fg = S.factor_grids(0.0)
    det = fg["_detail"]
    heat = np.clip(det["climate"]["hot_share"] / 0.5 * 100, 0, 100)
    flood = np.clip(100 - det["hand_score"], 0, 100) * (ds.grid()["dist_large_m"] <= 3000)
    slope = np.clip(100 - det["slope_score"], 0, 100)
    land = np.clip(100 - fg["land_cover"], 0, 100)
    gw = np.full_like(heat, 75.0)
    return 0.25 * heat + 0.2 * flood + 0.15 * slope + 0.25 * land + 0.15 * gw


# ------------------------------------------------------------------------------------ waterbody query
def waterbodies_in(bbox, zoom: int, max_features=3500):
    z = ds.waterbody_store()
    w, s, e, n = bbox
    bb = z["bbox"]
    m = (bb[:, 2] >= w) & (bb[:, 0] <= e) & (bb[:, 3] >= s) & (bb[:, 1] <= n)
    min_ha = 80 if zoom <= 7 else 30 if zoom == 8 else 10 if zoom == 9 else 4 if zoom == 10 else 1.5 if zoom == 11 else 0.5 if zoom == 12 else 0.15 if zoom == 13 else 0.0
    m &= z["area_ha"] >= min_ha
    idx = np.where(m)[0]
    total = len(idx)
    if total > max_features:
        idx = idx[np.argsort(-z["area_ha"][idx])[:max_features]]
    tol = 360.0 / (256 * 2 ** zoom) * 0.9
    ring_feat, off, coords = z["ring_feat"], z["ring_off"], z["coords"]
    # rings per feature
    sel = set(idx.tolist())
    feats = {int(i): [] for i in idx}
    ring_idx = np.where(np.isin(ring_feat, idx))[0]
    for ri in ring_idx:
        c = coords[off[ri]:off[ri + 1]]
        if len(c) > 12 and tol > 1e-6:
            keep = [0]; last = c[0]
            d2 = tol * tol
            for k in range(1, len(c) - 1):
                if (c[k, 0] - last[0]) ** 2 + (c[k, 1] - last[1]) ** 2 >= d2:
                    keep.append(k); last = c[k]
            keep.append(len(c) - 1)
            c = c[keep]
        if len(c) < 4:
            continue
        feats[int(ring_feat[ri])].append(np.round(c, 5).reshape(-1).tolist())
    out = []
    for i in idx:
        r = feats[int(i)]
        if r:
            out.append(dict(id=int(z["ids"][i]), name=str(z["names"][i]), area_ha=round(float(z["area_ha"][i]), 3), type=str(z["level_iii"][i]), rings=r))
    return dict(features=out, matched=int(total), returned=len(out), min_area_ha=min_ha)


# ------------------------------------------------------------------------------------ twin
def twin_heights(bbox, n=192):
    z = dem_window(bbox, n)
    return z


def twin_textures(bbox, n=1024, kind="landcover", footprint=None):
    w, s, e, nn = bbox
    if kind == "hillshade":
        z = dem_window(bbox, n)
        dy = (nn - s) * 110574 / n; dx = (e - w) * 111320 * math.cos(math.radians((s + nn) / 2)) / n
        hs = hillshade(z, dx, dy, exag=1.0)
        g8 = (255 * hs).astype("uint8")
        return png(np.dstack([g8, g8, g8, np.full(g8.shape, 255, "uint8")]))
    if kind in ("landcover", "landcover_after"):
        codes = wc_window(bbox, n)
        rgba = lc_rgba(codes, 255)
        if kind == "landcover_after" and footprint:
            m = polygon_mask_bbox(footprint, bbox, n)
            rgba[m, :3] = hex_rgb("#F5B942")
        return png(rgba)
    if kind == "water":
        return png(water_rgba(bbox, n))
    if kind == "suitability":
        from ..analytics import suitability as S
        fg = S.factor_grids(0.0); sc = S.composite(fg, S.normalise_weights(None))
        c0 = int((w - TILE["west"]) * GRID_N); c1 = int(math.ceil((e - TILE["west"]) * GRID_N)); r0 = int((TILE["north"] - nn) * GRID_N); r1 = int(math.ceil((TILE["north"] - s) * GRID_N))
        c0, r0 = max(0, c0), max(0, r0); c1, r1 = min(GRID_N, max(c1, c0 + 1)), min(GRID_N, max(r1, r0 + 1))
        sub = sc[r0:r1, c0:c1]
        return png(upsample(suit_rgba(sub), n))
    raise KeyError(kind)


def polygon_mask_bbox(poly, bbox, n):
    w, s, e, nn = bbox
    img = Image.new("L", (n, n), 0)
    pts = [((x - w) / (e - w) * n, (nn - y) / (nn - s) * n) for x, y in poly]
    ImageDraw.Draw(img).polygon(pts, fill=1, outline=1)
    return np.array(img, dtype=bool)


def water_rgba(bbox, n):
    z = ds.waterbody_store(); w, s, e, nn = bbox
    bb = z["bbox"]; idx = np.where((bb[:, 2] >= w) & (bb[:, 0] <= e) & (bb[:, 3] >= s) & (bb[:, 1] <= nn))[0]
    img = Image.new("L", (n, n), 0); d = ImageDraw.Draw(img)
    ring_feat, off, coords, role = z["ring_feat"], z["ring_off"], z["coords"], z["ring_role"]
    sel = np.isin(ring_feat, idx)
    for rr in (0, 1):
        for ri in np.where(sel & (role == rr))[0]:
            c = coords[off[ri]:off[ri + 1]]
            pts = list(zip(((c[:, 0] - w) / (e - w) * n).tolist(), ((nn - c[:, 1]) / (nn - s) * n).tolist()))
            if len(pts) >= 3:
                d.polygon(pts, fill=255 if rr == 0 else 0, outline=255 if rr == 0 else None)
    m = np.array(img) > 0
    out = np.zeros((n, n, 4), dtype="uint8"); out[m] = (47, 140, 255, 245)
    return out


def land_cover_change(bbox, polygon):
    """Actual WorldCover pixels covered by the proposed footprint polygon (10 m pixels)."""
    xs = [p[0] for p in polygon]; ys = [p[1] for p in polygon]
    w, e, s, n = min(xs), max(xs), min(ys), max(ys)
    nx = max(8, int((e - w) * 12000)); ny = max(8, int((n - s) * 12000))
    nn = max(nx, ny)
    codes = wc_window((w, s, e, n), nn)
    m = polygon_mask_bbox(polygon, (w, s, e, n), nn)
    px_ha = (111320 * math.cos(math.radians((s + n) / 2)) / 12000) * (110574 / 12000) / 1e4
    # rescale: sampled grid has nn x nn samples over the bbox; each represents (e-w)*(n-s) area / nn^2
    area_ha = (e - w) * 111320 * math.cos(math.radians((s + n) / 2)) * (n - s) * 110574 / 1e4
    tot = int(m.sum())
    out = {}
    for c, name in LC_CLASSES.items():
        cnt = int(((codes == c) & m).sum())
        if cnt:
            out[name] = dict(code=c, share_pct=cnt / max(tot, 1) * 100)
    poly_ha = polygon_area_ha(polygon)
    for k in out:
        out[k]["hectares"] = out[k]["share_pct"] / 100 * poly_ha
    return dict(footprint_ha=poly_ha, composition=out)


def polygon_area_ha(poly):
    lat0 = math.radians(sum(p[1] for p in poly) / len(poly))
    xy = [(p[0] * 111320 * math.cos(lat0), p[1] * 110574) for p in poly]
    a = 0.0
    for i in range(len(xy)):
        x1, y1 = xy[i]; x2, y2 = xy[(i + 1) % len(xy)]
        a += x1 * y2 - x2 * y1
    return abs(a) / 2 / 1e4
