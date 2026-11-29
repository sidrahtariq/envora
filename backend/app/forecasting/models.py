"""Statistical forecasting for Feature 5 (Future Risk Prediction).

Climate: monthly series from NASA POWER daily data -> OLS with linear trend + 2 annual harmonics.
Prediction intervals include parameter uncertainty. A hold-out backtest against a seasonal-climatology
baseline is reported. The source is a SINGLE grid cell - results are Regional Coverage Indicators.
"""
from __future__ import annotations
import calendar
import numpy as np
import pandas as pd
from scipy import stats

from ..services import data_service as ds

VARS = {
    "T2M": dict(label="Mean temperature", unit="°C", agg="mean"),
    "T2M_MAX": dict(label="Maximum temperature", unit="°C", agg="mean"),
    "T2M_MIN": dict(label="Minimum temperature", unit="°C", agg="mean"),
    "PRECTOTCORR": dict(label="Precipitation (monthly total)", unit="mm", agg="sum"),
    "RH2M": dict(label="Relative humidity", unit="%", agg="mean"),
    "WS10M": dict(label="Wind speed (10 m)", unit="m/s", agg="mean"),
    "ALLSKY_SFC_SW_DWN": dict(label="Solar radiation", unit="kWh/m²/day", agg="mean"),
}


def monthly_series(var: str) -> pd.Series:
    d = ds.climate_daily().dropna(subset=[var]).set_index("DATE")
    g = d[var].groupby(pd.Grouper(freq="MS"))
    cnt = g.count()
    if VARS[var]["agg"] == "sum":
        m = g.mean() * [calendar.monthrange(i.year, i.month)[1] for i in cnt.index]
    else:
        m = g.mean()
    days = np.array([calendar.monthrange(i.year, i.month)[1] for i in cnt.index])
    return m[(cnt >= 0.85 * days)]       # keep only (near-)complete months - incomplete months are not extrapolated


def _design(t, harmonics=2):
    cols = [np.ones_like(t), t]
    for k in range(1, harmonics + 1):
        cols += [np.sin(2 * np.pi * k * t), np.cos(2 * np.pi * k * t)]
    return np.column_stack(cols)


def fit_predict(s: pd.Series, horizon: int, nonneg=False):
    t0 = s.index[0]
    t = np.array([(i.year - t0.year) + (i.month - 1) / 12 for i in s.index])
    X = _design(t); y = s.values.astype(float)
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    res = y - X @ beta
    dof = len(y) - X.shape[1]
    sigma2 = float(res @ res / dof)
    XtXi = np.linalg.inv(X.T @ X)
    se = np.sqrt(sigma2 * np.diag(XtXi))
    tstat = beta[1] / se[1]; pval = float(2 * (1 - stats.t.cdf(abs(tstat), dof)))
    fut_idx = pd.date_range(s.index[-1] + pd.offsets.MonthBegin(1), periods=horizon, freq="MS")
    tf = np.array([(i.year - t0.year) + (i.month - 1) / 12 for i in fut_idx])
    Xf = _design(tf)
    mu = Xf @ beta
    sd = np.sqrt(sigma2 * (1 + np.einsum("ij,jk,ik->i", Xf, XtXi, Xf)))
    z = stats.t.ppf(0.975, dof)
    lo, hi = mu - z * sd, mu + z * sd
    if nonneg:
        mu, lo, hi = np.maximum(mu, 0), np.maximum(lo, 0), np.maximum(hi, 0)
    return dict(fitted=X @ beta, resid_sd=float(np.sqrt(sigma2)), slope_per_year=float(beta[1]), slope_se=float(se[1]), p_value=pval,
                dof=int(dof), fut_idx=fut_idx, mu=mu, lo=lo, hi=hi, beta=beta)


def backtest(s: pd.Series, hold=24, nonneg=False) -> dict:
    train, test = s.iloc[:-hold], s.iloc[-hold:]
    out = fit_predict(train, hold, nonneg)
    pred = out["mu"]
    err = test.values - pred
    clim = train.groupby(train.index.month).mean()
    base = np.array([clim[i.month] for i in test.index])
    mae, rmse = float(np.mean(np.abs(err))), float(np.sqrt(np.mean(err ** 2)))
    mae_b = float(np.mean(np.abs(test.values - base)))
    ss_res, ss_tot = float(np.sum(err ** 2)), float(np.sum((test.values - test.values.mean()) ** 2))
    cover = float(np.mean((test.values >= out["lo"]) & (test.values <= out["hi"])))
    return dict(holdout_months=hold, mae=mae, rmse=rmse, r2=1 - ss_res / ss_tot if ss_tot else float("nan"), baseline_mae=mae_b,
                skill_vs_climatology=1 - mae / mae_b if mae_b else float("nan"), interval_coverage_95=cover,
                holdout=[dict(date=str(d.date()), actual=float(a), predicted=float(p), lo=float(l), hi=float(h))
                         for d, a, p, l, h in zip(test.index, test.values, pred, out["lo"], out["hi"])])


def climate_forecast(var: str, horizon_months=60) -> dict:
    s = monthly_series(var)
    nn = var in ("PRECTOTCORR",)
    fp = fit_predict(s, horizon_months, nn)
    bt = backtest(s, 24, nn)
    clim_m = s.groupby(s.index.month).mean(); clim_sd = s.groupby(s.index.month).std()
    climatology = [dict(date=str(d.date()), mean=float(clim_m[d.month]), lo=float(clim_m[d.month] - 1.96 * clim_sd[d.month]),
                        hi=float(clim_m[d.month] + 1.96 * clim_sd[d.month])) for d in fp["fut_idx"]]
    return dict(climatology=climatology, 
        variable=var, label=VARS[var]["label"], unit=VARS[var]["unit"],
        training=dict(start=str(s.index[0].date()), end=str(s.index[-1].date()), months=int(len(s))),
        horizon_months=horizon_months,
        history=[dict(date=str(d.date()), value=float(v), fitted=float(f)) for d, v, f in zip(s.index, s.values, fp["fitted"])],
        forecast=[dict(date=str(d.date()), mean=float(m), lo=float(l), hi=float(h)) for d, m, l, h in zip(fp["fut_idx"], fp["mu"], fp["lo"], fp["hi"])],
        trend=dict(per_decade=fp["slope_per_year"] * 10, se_per_decade=fp["slope_se"] * 10, p_value=fp["p_value"],
                   significant=bool(fp["p_value"] < 0.05)),
        model=dict(name="OLS trend + 2 annual harmonics (monthly)", residual_sd=fp["resid_sd"], dof=fp["dof"]),
        backtest=bt, data_label="Forecast",
        coverage_notice="Regional Coverage Indicator: one NASA POWER grid cell (17.385°N, 78.4867°E). Not a district-wide forecast.")


def yearly_hot_days() -> dict:
    d = ds.climate_daily().dropna(subset=["T2M_MAX"])
    g = d.groupby("YEAR").agg(days=("T2M_MAX", "size"), hot35=("T2M_MAX", lambda x: int((x >= 35).sum())),
                              hot40=("T2M_MAX", lambda x: int((x >= 40).sum())), precip=("PRECTOTCORR", "sum"), tmax=("T2M_MAX", "mean"),
                              tmean=("T2M", "mean"))
    g["complete"] = g.days >= 350
    full = g[g.complete]
    tr = {}
    for col in ["hot35", "tmax", "precip", "tmean"]:
        if len(full) >= 5:
            r = stats.linregress(full.index.values.astype(float), full[col].values)
            tr[col] = dict(per_decade=float(r.slope * 10), p=float(r.pvalue), n=int(len(full)))
    return dict(years=[dict(year=int(y), days=int(r.days), hot35=int(r.hot35), hot40=int(r.hot40), precip=float(r.precip), tmax=float(r.tmax),
                            tmean=float(r.tmean), complete=bool(r.complete)) for y, r in g.iterrows()], trend=tr)


def classify(value, lo, hi, reverse=False):
    if reverse:
        value, lo, hi = -value, -lo, -hi
    return "Low" if value < lo else "Moderate" if value < hi else "High"


def risk_score_from_thresholds(value, lo, hi, reverse=False) -> float:
    if reverse:
        value, lo, hi = -value, -lo, -hi
    if value <= lo:
        return 33 * max(0.0, value / lo) if lo > 0 else 0
    if value <= hi:
        return 33 + 33 * (value - lo) / (hi - lo)
    return min(100.0, 66 + 34 * (value - hi) / max(abs(hi - lo), 1e-9))


def climate_risk() -> dict:
    prof = ds.climate_profile()
    th = ds.reference("environmental_risk_profiles")["climate_thresholds"]
    yh = yearly_hot_days()
    tr = yh["trend"]
    hot_days = prof["hot_days_per_year"]
    tmax_tr = tr.get("tmax", {}).get("per_decade", 0.0)
    pr_tr = tr.get("precip", {}).get("per_decade", 0.0)
    pr_mean = np.mean([y["precip"] for y in yh["years"] if y["complete"]]) if any(y["complete"] for y in yh["years"]) else 1
    pr_pct = pr_tr / pr_mean * 100 if pr_mean else 0
    inds = [
        dict(key="hot_days", label="Hot days (Tmax ≥ 35 °C) per year", value=hot_days, unit="days", thresholds=th["hot_days_per_year"],
             score=risk_score_from_thresholds(hot_days, *th["hot_days_per_year"]), label_cat="Observed Data"),
        dict(key="tmax_trend", label="Maximum-temperature trend", value=tmax_tr, unit="°C/decade", thresholds=th["tmax_trend_c_per_decade"],
             score=risk_score_from_thresholds(tmax_tr, *th["tmax_trend_c_per_decade"]), label_cat="Derived Analysis"),
        dict(key="precip_trend", label="Precipitation change", value=pr_pct, unit="% per decade", thresholds=th["precip_change_pct_per_decade"],
             score=risk_score_from_thresholds(-pr_pct, -th["precip_change_pct_per_decade"][0], -th["precip_change_pct_per_decade"][1]), label_cat="Derived Analysis"),
    ]
    rt = ds.reference("environmental_risk_profiles")["risk_thresholds"]
    for i in inds:
        i["class"] = "Low" if i["score"] < rt["low_max"] else "Moderate" if i["score"] < rt["moderate_max"] else "High"
    wts = [0.5, 0.25, 0.25]
    overall = float(sum(w * i["score"] for w, i in zip(wts, inds)))
    return dict(indicators=inds, overall_score=overall,
                overall_class="Low" if overall < rt["low_max"] else "Moderate" if overall < rt["moderate_max"] else "High",
                yearly=yh["years"], trend=tr,
                note="Short record (about 11 full years, one grid cell): trends are screening indicators, not statistically robust climate projections.")


def electricity_risk(dc_mwh: float, horizon=10) -> dict:
    te = ds.telangana_electricity()
    sc = ds.reference("power_demand_scenarios")["scenarios"]
    base_mu = te["annualised_requirement_mu"]
    th = ds.reference("environmental_risk_profiles")["electricity_thresholds"]
    years = list(range(0, horizon + 1))
    series = []
    for s in sc:
        g = s["annual_growth_pct"] / 100
        series.append(dict(id=s["id"], name=s["name"], growth_pct=s["annual_growth_pct"],
                           requirement_mu=[base_mu * (1 + g) ** y for y in years],
                           dc_share_pct=[dc_mwh / 1000 / (base_mu * (1 + g) ** y) * 100 for y in years]))
    ens = te["ens_pct_weighted"]
    share0 = dc_mwh / 1000 / base_mu * 100
    sc_ens = risk_score_from_thresholds(ens, *th["ens_pct"]); sc_share = risk_score_from_thresholds(share0, *th["dc_share_pct_of_state_requirement"])
    overall = 0.5 * sc_ens + 0.5 * sc_share
    rt = ds.reference("environmental_risk_profiles")["risk_thresholds"]
    cls = lambda x: "Low" if x < rt["low_max"] else "Moderate" if x < rt["moderate_max"] else "High"
    return dict(monthly=te["monthly"], cumulative=te["cumulative"], all_india_monthly=te["all_india_monthly"], scenarios=series, years=years,
                base_year_requirement_mu=base_mu, ens_pct=ens, dc_share_pct=share0,
                indicators=[dict(label="Energy not supplied (Telangana, weighted)", value=ens, unit="%", score=sc_ens, **{"class": cls(sc_ens)}),
                            dict(label="Facility share of Telangana requirement", value=share0, unit="%", score=sc_share, **{"class": cls(sc_share)})],
                overall_score=overall, overall_class=cls(overall), capacity_context=ds.fleet_intensity()["telangana_capacity_by_type"],
                capacity_total_mw=ds.fleet_intensity()["telangana_capacity_mw"],
                note="Seven CEA report months only; monthly and cumulative-YTD series are never mixed. Forward growth rates are Planning Baseline scenarios, not CEA forecasts.")


def groundwater_scenario(start_stage=None, rate_pts=None, horizon=None, dc_water_m3=0.0, gw_share_pct=None, profile_ids=None) -> dict:
    cfg = ds.reference("environmental_risk_profiles")
    d = cfg["groundwater_defaults"]
    start = d["start_stage_pct"] if start_stage is None else float(start_stage)
    horizon = int(d["horizon_years"] if horizon is None else horizon)
    share = d["share_of_dc_water_from_groundwater_pct"] if gw_share_pct is None else float(gw_share_pct)
    dc_mcm = dc_water_m3 * share / 100 / 1e6
    dc_pts = dc_mcm / d["state_extractable_mcm"] * 100
    years = list(range(0, horizon + 1))
    profs = []
    for p in cfg["groundwater_profiles"]:
        r = p["annual_stage_change_pts"] if rate_pts is None or p["id"] != "custom" else rate_pts
        base = [start + r * y for y in years]
        withdc = [b + (dc_pts if y > 0 else 0) for b, y in zip(base, years)]
        profs.append(dict(id=p["id"], name=p["name"], rate=r, description=p["description"], stage=base, stage_with_dc=withdc,
                          class_end=stage_class(withdc[-1])))
    if rate_pts is not None:
        base = [start + float(rate_pts) * y for y in years]
        withdc = [b + (dc_pts if y > 0 else 0) for b, y in zip(base, years)]
        profs.append(dict(id="custom", name="User-defined profile", rate=float(rate_pts), description="User assumption", stage=base, stage_with_dc=withdc, class_end=stage_class(withdc[-1])))
    return dict(label="Illustrative Scenario", start_stage=start, start_basis=d["start_basis"], horizon=horizon, years=years,
                profiles=profs, dc_groundwater_mcm=dc_mcm, dc_share_pts=dc_pts, gw_share_pct=share,
                hyderabad_stage_pct=d["hyderabad_district_stage_pct"], hyderabad_basis=d["hyderabad_basis"],
                classes=cfg["stage_classes"],
                note="Planning-risk scenarios using user-configurable assumptions. They are not observed groundwater measurements and the CGWB PDFs contain no structured time-series used here.")


def stage_class(x):
    c = ds.reference("environmental_risk_profiles")["stage_classes"]
    return "Safe" if x < c["safe_max"] else "Semi-critical" if x < c["semi_critical_max"] else "Critical" if x < c["critical_max"] else "Over-exploited"
