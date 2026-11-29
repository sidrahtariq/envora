ENVORA CLEANED DATA PACKAGE

Included analysis-ready datasets:
1) NASA_POWER_Hyderabad_daily_clean.csv
   - Daily Hyderabad point/grid-cell meteorological data, 2015-01-01 to 2026-11-28.
   - NASA -999 missing-data sentinels converted to blank values; DATE added in ISO format; no duplicate or invalid dates found.
   - Parameters: T2M, T2M_MAX, T2M_MIN (deg C), PRECTOTCORR (mm/day), RH2M (%), WS10M (m/s), ALLSKY_SFC_SW_DWN (kWh/m2/day).
   - NASA_POWER_metadata.txt preserves the original source metadata.
2) CEA_CO2_Baseline_v22_cleaned.xlsx
   - All five original worksheets retained; surrounding whitespace trimmed in text cells.
   - CEA_Main_Data_clean.csv is a flat export of non-empty rows from the Data worksheet (56 columns).
   - CEA_CO2_v22_User_Guide.pdf retained for interpretation.
3) SRTMGL1_Hyderabad_region_30m_clean.tif
   - SRTM tile N17E078; EPSG:4326; approx. 30 m; elevation in metres; lossless compression.
4) ESA_WorldCover_2021_Hyderabad_region_10m_clean.tif
   - ESA WorldCover v200, 2021, 10 m; clipped to 78-79E, 17-18N (same Hyderabad-region tile footprint as SRTM).
   - Original class codes preserved; 0 is NoData. Common class codes: 10 tree cover, 20 shrubland, 30 grassland, 40 cropland, 50 built-up, 60 bare/sparse vegetation, 80 permanent water bodies.

Reference-only documents (not GIS analysis layers):
- Bhuvan LULC technical document and India 2024-25 map PDF. These are retained for reference; the map PDF is not a raster/vector GIS data layer.

Important limitations:
- This package contains only the files provided so far. CGWB groundwater, water-body fraction and electricity demand/supply datasets were not supplied and are not included.
- NASA POWER is a single coordinate/grid-cell time series, not a city-wide weather raster.
- ESA WorldCover is 2021, not 2024-25.
- SRTM provides terrain elevation, not 3D buildings or street geometry.
- The SRTM tile and clipped WorldCover tile have the same nominal 1-degree area but different pixel resolutions and slightly different pixel-edge bounds; reproject/resample to a common grid before pixel-by-pixel modelling.
- Cleaning preserved observations and did not impute missing measurements.
