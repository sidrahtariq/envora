import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import pytest
from starlette.testclient import TestClient


@pytest.fixture(scope="session")
def client():
    from backend.app.main import app
    return TestClient(app)
