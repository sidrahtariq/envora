"""Central configuration and filesystem layout for ENVORA."""
from pathlib import Path
import os

ROOT = Path(os.environ.get("ENVORA_ROOT", Path(__file__).resolve().parents[3]))
DATA = ROOT / "data"
CLEANED = DATA / "cleaned"            # original cleaned datasets - never modified
DERIVED = DATA / "derived"            # application-generated analytical outputs
REFERENCE = DATA / "reference"        # editable static planning baselines (JSON)
MANIFESTS = DATA / "manifests"
FRONTEND_DIST = ROOT / "frontend" / "dist"

# Source files (relative to data/cleaned)
SRC = {
    "wb_zip": CLEANED / "water_bodies" / "telangana_water_bodies_clean_geojson.zip",
    "wb_gpkg": CLEANED / "water_bodies" / "telangana_water_bodies_clean.gpkg",
    "wb_csv": CLEANED / "water_bodies" / "telangana_water_bodies_attributes.csv",
    "elec": CLEANED / "electricity_supply" / "electricity_supply_clean.csv",
    "elec_tg": CLEANED / "electricity_supply" / "telangana_electricity_supply_clean.csv",
    "elec_in": CLEANED / "electricity_supply" / "all_india_electricity_supply_clean.csv",
    "co2_wide": CLEANED / "carbon_emissions" / "carbon_emissions_clean_wide.csv",
    "co2_long": CLEANED / "carbon_emissions" / "carbon_emissions_clean_long.csv",
    "co2_pkgB": CLEANED / "climate_terrain" / "CEA_Main_Data_clean.csv",
    "nasa": CLEANED / "climate_terrain" / "NASA_POWER_Hyderabad_daily_clean.csv",
    "srtm": CLEANED / "climate_terrain" / "SRTMGL1_Hyderabad_region_30m_clean.tif",
    "wc": CLEANED / "climate_terrain" / "ESA_WorldCover_2021_Hyderabad_region_10m_clean.tif",
    "gw_dir": CLEANED / "groundwater_reference_reports",
}

# Hyderabad study tile (both rasters): lon 78-79E, lat 17-18N
TILE = dict(west=78.0, east=79.0, south=17.0, north=18.0)
GRID_N = 400                      # analysis grid 400x400 (cell = 1/400 deg ~ 0.27 km)
NASA_POINT = dict(lat=17.385, lon=78.4867, merra_elev_m=494.59)

LC_CLASSES = {10: "Tree cover", 20: "Shrubland", 30: "Grassland", 40: "Cropland",
              50: "Built-up", 60: "Bare / sparse vegetation", 80: "Permanent water bodies"}
LC_COLORS = {10: "#1f8a5b", 20: "#8aa65a", 30: "#b9d36b", 40: "#e0c068",
             50: "#e8505b", 60: "#c9b9a0", 80: "#2f8cff"}
