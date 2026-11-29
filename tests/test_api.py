"""API contract: every module returns meaningful, labelled data on load."""
import pytest


def test_health(client):
    assert client.get("/api/health").json()["status"] == "ok"


@pytest.mark.parametrize("path", ["/api/meta", "/api/catalogue", "/api/overview", "/api/whatif/defaults", "/api/climate/profile", "/api/risk/summary", "/api/risk/matrix"])
def test_get_endpoints_ok(client, path):
    r = client.get(path)
    assert r.status_code == 200 and r.json()


@pytest.mark.parametrize("name", ["suitability_weights", "data_center_baseline", "cooling_benchmarks", "scenario_presets", "environmental_risk_profiles", "power_demand_scenarios", "water_demand_scenarios", "carbon_assumptions"])
def test_reference_files(client, name):
    r = client.get(f"/api/reference/{name}")
    assert r.status_code == 200 and r.json()


def test_unknown_reference_404(client):
    assert client.get("/api/reference/nope").status_code in (400, 404)


def test_layer_png(client):
    r = client.get("/api/layers/elevation.png?bbox=78,17,79,18&w=256")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"


def test_twin_scene_and_textures(client):
    bb = "78.33,17.40,78.43,17.50"
    s = client.get(f"/api/twin/scene?bbox={bb}&n=64").json()
    assert s["n"] == 64 and s["max"] > s["min"] and s["heights_b64"]
    for k in ["hillshade", "landcover", "water", "suitability"]:
        r = client.get(f"/api/twin/texture/{k}.png?bbox={bb}&n=128")
        assert r.status_code == 200 and r.content[:4] == b"\x89PNG"


def test_twin_footprint_uses_real_pixels(client):
    poly = [[78.38, 17.45], [78.39, 17.45], [78.39, 17.46], [78.38, 17.46]]
    j = client.post("/api/twin/footprint", json={"polygon": poly}).json()
    assert j["label"] == "Illustrative Scenario"
    assert j["change"]["footprint_ha"] > 50
    assert abs(sum(v["share_pct"] for v in j["change"]["composition"].values()) - 100) < 1e-6


def test_twin_footprint_rejects_empty(client):
    assert client.post("/api/twin/footprint", json={}).status_code == 400


def test_electricity_and_groundwater_risk(client):
    e = client.post("/api/risk/electricity", json={}).json()
    g = client.post("/api/risk/groundwater", json={}).json()
    assert e and g
    assert "Illustrative" in str(g)


def test_climate_forecast_has_intervals(client):
    j = client.get("/api/risk/climate?var=T2M&horizon=24").json()
    f = j["forecast"]
    assert len(f) == 24
    assert all(p["lo"] <= p["mean"] <= p["hi"] for p in f)
    assert j["backtest"]["mae"] > 0


def test_climate_forecast_rejects_unknown_variable(client):
    assert client.get("/api/risk/climate?var=BOGUS").status_code == 400
