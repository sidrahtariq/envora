# ENVORA dataset cleaning report

Processing date: 2026-11-29

## Scope

The uploaded materials were reviewed and prepared without inventing values. Source values were retained. Cleaning was limited to structural normalization, whitespace/header standardization, type conversion, geometry validation, and export to analysis-friendly formats. Missing values were not imputed.

## 1. Carbon emissions — CEA CO2 Baseline Database Version 22.0

- Source: `1._Baseline_Carbon_Dioxide_Emission_Database_Version_22.0(1).xlsx`
- Data sheet: 2,730 rows read; 2,728 non-empty rows retained; 0 exact duplicate rows removed.
- Four repeated plant/unit keys were flagged for review. They were retained because at least some rows differ in commissioning date or other source fields; no records were removed on key alone.
- 56 source columns retained after standardizing column names.
- Annual data spans FY 2017-18 through FY 2025-26.
- Exports: clean wide CSV/XLSX and tidy long CSV.
- Blank values remain blank; they were not replaced with zero.
- The original workbook and CEA user guide are included for traceability.

## 2. Electricity supply — CEA monthly Power Supply Position reports

- Source reports: 7 PDFs covering April 2025, July 2025, October 2025, June 2026, July 2026, August 2026 and October 2026.
- Extracted 547 records, including monthly and cumulative year-to-date values where provided.
- Fields include report month, period type, entity, energy requirement, energy supplied, energy not supplied and shortfall percentage.
- Values retain the source unit MU (million units) and source rounding.
- State/utility, regional totals and All India totals are retained; do not sum totals together with constituent states.
- Separate Telangana-only and All India CSVs are included.
- Gaps between report months are not filled or interpolated.

## 3. Water bodies / wetlands — Telangana GeoJSON

- Source: `wb_ts_geojson.zip`, containing `wb_sac_ts.GeoJSON`.
- 48,192 features retained; all are Telangana features in the source.
- Source CRS: EPSG:7755; web-map export reprojected to EPSG:4326.
- 4 invalid geometries were repaired using geometry validation; 0 invalid geometries remain.
- No features were removed for repeated names; repeated wetland names can represent different mapped features.
- Required ID/name/area/latitude/longitude attributes were present in the source.
- Exports: GeoPackage, compressed WGS84 GeoJSON, and attribute CSV.
- The original source ZIP is not duplicated in this cleaned package; the original upload remains separate in the conversation.

## 4. Groundwater yearbooks — CGWB Telangana

- Source reports: 2022-23, 2023-24 and 2024-25.
- Original PDFs are retained, and page-separated searchable text exports are included.
- These are official report documents containing narrative, charts, maps and annexure tables, not a raw observation-level CSV dataset. The tables and figures have **not** been silently guessed or converted into measurements.
- For analytical groundwater time series, the district/well-level tables or original CGWB monitoring data should be extracted and validated separately before use.

## Important modelling cautions

- The CEA carbon database contains plant/unit generation and emissions factors; it is not a direct dataset of emissions from a proposed data centre. It can support grid-emission-factor estimation with the correct methodology and year.
- The power-supply reports are state/region-level monthly and cumulative demand/supply statistics, not facility-level available capacity or hourly grid reliability.
- The Telangana waterbody layer maps wetlands/water bodies; it does not by itself provide groundwater availability, water-table depth, safe yield or permitted industrial withdrawals.
- These uploaded files do not yet provide a complete dataset for all seven ENVORA features. Climate/weather, land-use/terrain/flood risk, local grid capacity and water availability still require appropriate additional data sources.
