"""Central data service: loads actual cleaned datasets, derived grids and static reference JSON."""
from __future__ import annotations
import json
from functools import lru_cache
import numpy as np
import pandas as pd

from ..core.config import SRC, DERIVED, REFERENCE, TILE, GRID_N, NASA_POINT, LC_CLASSES

REF_NAMES = ["data_center_baseline", "scenario_presets", "cooling_benchmarks", "suitability_weights",
             "environmental_risk_profiles", "power_demand_scenarios", "water_demand_scenarios", "carbon_assumptions"]


def reference(name: str) -> dict:
    """Static reference JSON - re-read each call so edits apply without code changes."""
    return json.loads((REFERENCE / f"{name}.json").read_text())


def all_reference() -> dict:
    return {n: reference(n) for n in REF_NAMES}


@lru_cache(maxsize=1)
def grid() -> dict:
    z = np.load(DERIVED / "grid.npz")
    g = {k: z[k] for k in z.files if k != "meta"}
    g["meta"] = json.loads(str(z["meta"]))
    return g


@lru_cache(maxsize=1)
def srtm() -> np.ndarray:
    return np.load(DERIVED / "srtm_30m.npy", mmap_mode="r")


@lru_cache(maxsize=1)
def worldcover() -> np.ndarray:
    return np.load(DERIVED / "worldcover_10m.npy", mmap_mode="r")


@lru_cache(maxsize=1)
def catalogue() -> dict:
    return json.loads((DERIVED / "catalogue.json").read_text())


@lru_cache(maxsize=1)
def gw_evidence() -> list:
    return json.loads((DERIVED / "groundwater_evidence.json").read_text())


@lru_cache(maxsize=1)
def nasa() -> pd.DataFrame:
    df = pd.read_csv(SRC["nasa"], parse_dates=["DATE"])
    return df


@lru_cache(maxsize=1)
def electricity() -> pd.DataFrame:
    return pd.read_csv(SRC["elec"])


@lru_cache(maxsize=1)
def co2_long() -> pd.DataFrame:
    return pd.read_csv(SRC["co2_long"])


@lru_cache(maxsize=1)
def co2_wide() -> pd.DataFrame:
    return pd.read_csv(SRC["co2_wide"])


@lru_cache(maxsize=1)
def waterbody_store() -> dict:
    z = np.load(DERIVED / "waterbodies.npz", allow_pickle=False)
    return {k: z[k] for k in z.files}


# ---------------------------------------------------------------------------- derived data summaries
def last_valid_nasa_date() -> pd.Timestamp:
    d = nasa().dropna(subset=["T2M"])
    return d.DATE.max()


@lru_cache(maxsize=1)
def telangana_electricity() -> dict:
    e = electricity()
    tg = e[e.entity == "Telangana"].copy()
    mon = tg[tg.period_type == "monthly"].sort_values("report_month")
    cum = tg[tg.period_type == "cumulative_ytd"].sort_values("report_month")
    ind = e[(e.entity == "All India") & (e.period_type == "monthly")].sort_values("report_month")
    rows = lambda d: d[["report_month", "period_label", "energy_requirement_mu", "energy_supplied_mu",
                        "energy_not_supplied_mu", "energy_not_supplied_pct", "source_pdf"]].to_dict("records")
    req = mon.energy_requirement_mu
    ens_pct = float((mon.energy_not_supplied_mu.sum() / req.sum()) * 100) if req.sum() else 0.0
    return dict(monthly=rows(mon), cumulative=rows(cum), all_india_monthly=rows(ind),
                mean_monthly_requirement_mu=float(req.mean()),
                annualised_requirement_mu=float(req.mean() * 12),
                ens_pct_weighted=ens_pct,
                max_ens_pct_month=float((mon.energy_not_supplied_mu / mon.energy_requirement_mu * 100).max()))


@lru_cache(maxsize=1)
def fleet_intensity() -> dict:
    """Derived Analysis: fleet-average stack emissions intensity of CEA-listed units, per FY.
    sum(absolute emissions) / sum(net generation); rows with null generation/emissions are excluded (never zeroed)."""
    l = co2_long()
    out = {}
    for scope, mask in [("Telangana", l.state.str.upper() == "TELANGANA"), ("India", l.state.notna())]:
        d = l[mask].dropna(subset=["net_generation_gwh", "absolute_emissions_t_co2"])
        g = d.groupby("financial_year").agg(gen_gwh=("net_generation_gwh", "sum"), emis_t=("absolute_emissions_t_co2", "sum"),
                                              units=("name", "size")).reset_index()
        g["t_per_mwh"] = g.emis_t / (g.gen_gwh * 1000)
        out[scope] = g.to_dict("records")
    th = l[(l.state.str.upper() == "TELANGANA") & (l.type == "THERMAL")].dropna(subset=["net_generation_gwh", "absolute_emissions_t_co2"])
    g = th.groupby("financial_year").agg(gen_gwh=("net_generation_gwh", "sum"), emis_t=("absolute_emissions_t_co2", "sum")).reset_index()
    g["t_per_mwh"] = g.emis_t / (g.gen_gwh * 1000)
    out["Telangana thermal"] = g.to_dict("records")
    w = co2_wide()
    tw = w[w.state.str.upper() == "TELANGANA"]
    out["telangana_capacity_mw"] = float(tw.capacity_as_on_31_03_2026_mw.sum())
    out["telangana_units"] = int(len(tw))
    out["telangana_capacity_by_type"] = tw.groupby("type").capacity_as_on_31_03_2026_mw.sum().round(1).to_dict()
    out["india_capacity_mw"] = float(w.capacity_as_on_31_03_2026_mw.sum())
    return out


def latest_fleet_intensity(scope="Telangana") -> dict:
    rows = fleet_intensity()[scope]
    for r in reversed(rows):
        if r["gen_gwh"] > 0:
            return r
    return rows[-1]


# ---------------------------------------------------------------------------- NASA climate
def wet_bulb(t, rh):
    """Stull (2011) wet-bulb approximation from dry-bulb degC and RH %; valid for RH 5-99 %, T -20..50."""
    t = np.asarray(t, dtype=float); rh = np.asarray(rh, dtype=float)
    return (t * np.arctan(0.151977 * np.sqrt(rh + 8.313659)) + np.arctan(t + rh) - np.arctan(rh - 1.676331)
            + 0.00391838 * rh ** 1.5 * np.arctan(0.023101 * rh) - 4.686035)


@lru_cache(maxsize=1)
def climate_daily() -> pd.DataFrame:
    d = nasa().copy()
    d["TW"] = wet_bulb(d.T2M, d.RH2M)
    d["TW_DEPR"] = d.T2M - d.TW
    return d


@lru_cache(maxsize=1)
def climate_profile() -> dict:
    d = climate_daily()
    v = d.dropna(subset=["T2M"])
    hot = float((v.T2M_MAX >= 35).mean())
    clim = (v.groupby("MO").agg(T2M=("T2M", "mean"), T2M_MAX=("T2M_MAX", "mean"), T2M_MIN=("T2M_MIN", "mean"),
                                RH2M=("RH2M", "mean"), WS10M=("WS10M", "mean"), SOLAR=("ALLSKY_SFC_SW_DWN", "mean"),
                                TW=("TW", "mean"), TW_DEPR=("TW_DEPR", "mean")).round(3))
    ann_rain = v.groupby("YEAR").PRECTOTCORR.sum()
    full_years = v.groupby("YEAR").size()
    full_years = full_years[full_years >= 360].index
    monthly_rain = v.groupby(["YEAR", "MO"]).PRECTOTCORR.sum().groupby("MO").mean().round(2)
    clim["PRECIP_MM"] = monthly_rain
    return dict(
        n_days=int(len(v)), first=str(v.DATE.min().date()), last=str(v.DATE.max().date()),
        mean_t=float(v.T2M.mean()), mean_tmax=float(v.T2M_MAX.mean()), mean_tmin=float(v.T2M_MIN.mean()),
        peak_tmax=float(v.T2M_MAX.max()), rh=float(v.RH2M.mean()), ws=float(v.WS10M.mean()),
        solar=float(v.ALLSKY_SFC_SW_DWN.mean()), tw_mean=float(v.TW.mean()), tw_depr_mean=float(v.TW_DEPR.mean()),
        tw_p95=float(v.TW.quantile(0.95)), annual_precip_mm=float(ann_rain.loc[full_years].mean()) if len(full_years) else float("nan"),
        hot_share_35=hot, hot_days_per_year=hot * 365.25, hot_share_40=float((v.T2M_MAX >= 40).mean()),
        free_cool_share=float((v.T2M < 20).mean()), monthly=clim.reset_index().to_dict("records"),
        missing_cells=int(d[["T2M", "T2M_MAX", "T2M_MIN", "PRECTOTCORR", "RH2M", "WS10M", "ALLSKY_SFC_SW_DWN"]].isna().sum().sum()),
    )


@lru_cache(maxsize=1)
def hot_share_curve() -> tuple:
    """Fraction of days with Tmax >= threshold after shifting temperatures by delta (lapse-rate adjustment)."""
    d = climate_daily().dropna(subset=["T2M_MAX"])
    thr = reference("suitability_weights")["climate"]["hot_day_threshold_c"]
    deltas = np.linspace(-4, 4, 81)
    shares = np.array([(d.T2M_MAX + dl >= thr).mean() for dl in deltas])
    return deltas, shares


def lc_label(code): return LC_CLASSES.get(int(code), str(code))
