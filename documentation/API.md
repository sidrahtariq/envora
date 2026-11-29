# ENVORA API

Base URL `http://127.0.0.1:8000`. JSON unless noted. Errors: `{"error": "..."}` with HTTP 400/404.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness |
| GET | `/api/meta`, `/api/catalogue`, `/api/overview` | Dataset catalogue, provenance, overview KPIs/charts |
| GET | `/api/reference`, `/api/reference/{name}` | Editable reference JSONs |
| POST | `/api/site/recommend` | Body: `{weights?, region?{sector\|bbox\|polygon}, top_n?, it_load_mw?, required_land_ha?, pue?, utilisation_pct?, wue_l_per_kwh?}` → ranked candidates, zones, sector stats, class shares, confidence, verification items |
| POST | `/api/site/evaluate` | Body: `{lon, lat, weights?}` → factor scores, climate, water, land cover for a point |
| GET | `/api/layers/{elevation\|landcover\|slope\|risk\|waterdensity\|suitability}.png` | Full-tile raster overlays georeferenced to 78–79°E, 17–18°N; suitability accepts `?w=` (six comma-separated weights) and `?mwh=` |
| GET | `/api/waterbodies?bbox=w,s,e,n&zoom=z` | Real waterbody polygons in view (GeoJSON-like) |
| POST | `/api/whatif` | Body: `{inputs:{it_load_mw, pue, utilisation_pct, operating_hours_per_year, wue_l_per_kwh, emission_factor_kg_per_kwh, …}, ramp_years?, decarb_pct?}` → results, worked formulas, comparison, sensitivity, timeline |
| GET | `/api/whatif/defaults` | Planning-baseline defaults and presets |
| POST | `/api/explain` | Body: `{lon?, lat?, weights?, zone?}` → contributions, Shapley values, risks, text, sources, confidence, missing info |
| GET | `/api/twin/scene?bbox=&n=` | Base64 int16 SRTM heights for the WebGL terrain |
| GET | `/api/twin/texture/{hillshade\|landcover\|landcover_after\|water\|suitability}.png?bbox=&n=[&fp=json]` | Terrain textures |
| POST | `/api/twin/footprint` | Body: `{polygon:[[lon,lat],…], inputs?}` → WorldCover composition under the footprint + What-If impact (Illustrative Scenario) |
| GET | `/api/climate/profile` | NASA POWER monthly/annual profile, wet-bulb, hot days |
| GET | `/api/risk/climate?var=T2M\|T2M_MAX\|T2M_MIN\|PRECTOTCORR\|RH2M\|WS10M\|ALLSKY_SFC_SW_DWN&horizon=months` | Forecast with intervals, backtest, trend |
| GET | `/api/risk/summary`, `/api/risk/matrix` | Risk summary and category × horizon matrix |
| POST | `/api/risk/electricity` | Body `{inputs?, horizon?}` → growth scenarios |
| POST | `/api/risk/groundwater` | Body `{inputs?, start_stage?, custom_rate?, horizon?, gw_share_pct?}` → illustrative groundwater profiles |
| POST | `/api/capacity` | Body: `{inputs?, weights?, priorities?, region?}` → outcome, category scores, sector heatmap, evidence, verification items |
| POST | `/api/cooling` | Body: `{it_load_mw, utilisation_pct, water_scarcity, priorities, wue_cap, …}` → ranked technologies, explanation, climate stress |

Example:
```bash
curl -s -X POST localhost:8000/api/whatif -H 'content-type: application/json' -d '{"inputs":{"it_load_mw":20,"pue":1.35}}' | jq .result.electricity_mwh
```
