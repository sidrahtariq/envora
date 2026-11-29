"""What-If arithmetic, cooling benchmarks and capacity logic."""
import math
from backend.app.analytics import whatif


def test_default_electricity_exact():
    r = whatif.calc({})
    # 20 MW x 1000 x 1.35 x 8760 h x 0.85
    assert math.isclose(r["electricity_mwh"], 20 * 1.35 * 8760 * 0.85, rel_tol=1e-9)
    assert round(r["electricity_mwh"]) == 201042


def test_water_and_carbon_chain():
    r = whatif.calc({})
    assert math.isclose(r["water_m3"], r["electricity_mwh"] * 1000 * r["inputs"]["wue_l_per_kwh"] / 1000, rel_tol=1e-9)
    assert math.isclose(r["carbon_t"], r["electricity_mwh"] * r["inputs"]["emission_factor_kg_per_kwh"], rel_tol=1e-9)


def test_linear_scaling_in_it_load():
    a = whatif.calc({"it_load_mw": 10})["electricity_mwh"]
    b = whatif.calc({"it_load_mw": 20})["electricity_mwh"]
    assert math.isclose(b, 2 * a, rel_tol=1e-9)


def test_zero_wue_gives_zero_water():
    assert whatif.calc({"wue_l_per_kwh": 0})["water_m3"] == 0


def test_cooling_ranks_all_four(client):
    j = client.post("/api/cooling", json={}).json()
    ids = {t["id"] for t in j["technologies"]}
    assert ids == {"air", "water", "evaporative", "hybrid"}
    ranks = sorted(t["rank"] for t in j["technologies"])
    assert ranks == [1, 2, 3, 4]
    assert j["recommended"] == next(t["id"] for t in j["technologies"] if t["rank"] == 1)


def test_cooling_water_scarcity_prefers_low_water(client):
    j = client.post("/api/cooling", json={"water_scarcity": 1.0}).json()
    top = next(t for t in j["technologies"] if t["rank"] == 1)
    worst_water = max(t["water_m3"] for t in j["technologies"])
    assert top["water_m3"] < worst_water


def test_capacity_outcome_is_one_of_three(client):
    j = client.post("/api/capacity", json={}).json()
    assert j["outcome"] in {"Preliminary favourable", "Preliminary constrained", "Insufficient evidence"}
    assert len(j["categories"]) == 4 and len(j["sector_heatmap"]) == 9
    assert j["verification"], "verification items must be listed"
