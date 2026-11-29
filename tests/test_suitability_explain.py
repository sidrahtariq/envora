"""Suitability model, candidate selection and Shapley additivity."""
import math
import numpy as np
from backend.app.analytics import suitability as S


def test_weights_normalise_to_one():
    w = S.normalise_weights({"land_cover": 3, "terrain": 3, "climate": 0, "water": 0, "electricity": 0, "carbon": 0})
    assert math.isclose(sum(w.values()), 1.0, rel_tol=1e-9)


def test_composite_in_range():
    fg = S.factor_grids(0.0)
    sc = S.composite(fg, S.normalise_weights(None))
    assert np.nanmin(sc) >= 0 and np.nanmax(sc) <= 100
    assert sc.shape == (400, 400)


def test_candidates_ranked_and_separated(client):
    j = client.post("/api/site/recommend", json={}).json()
    c = j["candidates"]
    assert len(c) >= 3
    assert [x["rank"] for x in c] == sorted(x["rank"] for x in c)
    assert all(c[i]["window_score"] >= c[i + 1]["window_score"] - 1e-9 for i in range(len(c) - 1))
    assert set(j["zones"]) >= {"A"}
    assert "preliminary" in j["disclaimer"].lower()


def test_changing_weights_changes_scores(client):
    a = client.post("/api/site/recommend", json={}).json()["candidates"][0]["window_score"]
    b = client.post("/api/site/recommend", json={"weights": {"land_cover": 0.05, "terrain": 0.05, "climate": 0.7, "water": 0.1, "electricity": 0.05, "carbon": 0.05}}).json()["candidates"][0]["window_score"]
    assert a != b


def test_explain_contributions_sum_to_score(client):
    j = client.post("/api/explain", json={}).json()
    assert math.isclose(sum(c["points"] for c in j["contributions"]), j["total_points"], abs_tol=1e-6)
    assert j["site"] and j["text"]


def test_shapley_is_additive(client):
    s = client.post("/api/explain", json={}).json()["shap"]
    total = s["base_value"] + sum(f["shap"] for f in s["features"])
    assert math.isclose(total, s["prediction"], abs_tol=1e-6)
    assert abs(s["additivity_residual"]) < 1e-6
    assert s["surrogate_r2_spatial_holdout"] > 0.8


def test_missing_inputs_use_defaults(client):
    r = client.post("/api/whatif", json={"it_load_mw": None})
    assert r.status_code in (200, 400)
