# Methodology

**Grid.** 400×400 cells of 0.0025° (~0.27 km, 7.34 ha). SRTM 9×9 block mean; WorldCover 30×30 class fractions (nodata excluded); slope from native 30 m gradients; waterbody polygons rasterised at 1/3600° with Euclidean distance transforms; HAND-style proxy = height above the nearest large (≥10 ha) waterbody.

**Suitability (0–100).** Six sub-scores with default weights land cover 30 %, terrain 15 %, climate 20 %, water context 15 %, electricity 10 %, carbon 10 % (editable). Climate is lapse-rate adjusted from the single NASA POWER cell; water includes a groundwater-stress penalty; electricity and carbon are regional constants from CEA. Candidates = windows meeting buildable-area, water-fraction ≤ 0.2 and slope ≤ 10° rules, non-max suppressed at 5 km. Zones A/B/C use balanced, water-priority and terrain-priority weight profiles.

**Explainability.** Factor contributions are exact (weight × score). Shapley values are exact interventional values (4,096 coalitions of 12 features, 48-cell background) for a gradient-boosting surrogate trained on 8,000 northern cells and tested on 3,000 southern cells (spatial block hold-out). Efficiency (base + Σφ = prediction) is tested.

**Forecasting.** OLS trend + two annual harmonics on monthly series; t-based prediction intervals; 24-month hold-out versus climatology; skill reported honestly (often ≈ climatology). Electricity growth 3/5/7.5 %; groundwater profiles are illustrative.

**What-If.** `E = IT load × 1000 × PUE × hours × utilisation`; `W = E × WUE`; `C = E × EF`.

**Cooling.** Stress index from dry-bulb, wet-bulb and wet-bulb depression scales benchmark PUE/WUE ranges; composite = water, energy, climate fit, simplicity with user priorities and water scarcity.

**Capacity.** Pressure 0–100 for water, electricity, land, climate; headroom = 100 − Σ priority × pressure. Favourable if index ≥ 62 and every category ≥ 40; constrained if index < 48 or any category < 30; otherwise insufficient evidence. Regional context is never presented as verified local capacity.
