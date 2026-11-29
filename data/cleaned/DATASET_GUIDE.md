# Clean dataset guide

## Carbon emissions
- `carbon_emissions_clean_wide.csv` / `.xlsx`: one source row per plant/unit; all source years and fields retained.
- `carbon_emissions_clean_long.csv`: one row per plant/unit per financial year, suitable for filtering and charting.
- Emissions are in tonnes CO2; generation is in GWh; specific emissions are in t CO2/MWh.
- Nulls mean the source did not provide a value. Do not convert nulls to zero.

## Electricity supply
- `electricity_supply_clean.csv`: normalized state/utility, regional and national records.
- `period_type=monthly` represents the named month.
- `period_type=cumulative_ytd` represents the source's April-to-report-month cumulative period.
- Requirement, supplied and not supplied values are in MU (million units).
- `energy_not_supplied_pct` is the percentage as printed in the report.
- Use only one period type in a time series. Do not combine regional/national totals with state records.

## Water bodies
- `telangana_water_bodies_clean.gpkg`: GIS-ready layer, source CRS EPSG:7755.
- `telangana_water_bodies_clean.geojson`: WGS84 (EPSG:4326), ready for web map use.
- `telangana_water_bodies_clean_geojson.zip`: compressed GeoJSON for transfer.
- `telangana_water_bodies_attributes.csv`: non-spatial attributes.
- The source contains wetlands/waterbody polygons. It is not a groundwater availability or water-withdrawal dataset.

## Groundwater yearbooks
- The original CGWB reports are kept in `groundwater_reference_reports/original_pdfs/`.
- `*_extracted_text.txt` files are page-separated text extracts for search and review.
- The annexure tables/maps have not been converted into structured well-level observations in this cleaning pass.

## Source traceability
Original uploaded source files are retained beside the clean exports wherever relevant. Processing never fabricates values, fills missing observations, or alters source measurements.
