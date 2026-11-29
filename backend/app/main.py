"""ENVORA backend entry point (Starlette ASGI app; also serves the built frontend)."""
from pathlib import Path
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware
from starlette.responses import FileResponse, JSONResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from .api.routes import routes
from .core.config import FRONTEND_DIST, DERIVED


def ensure_derived():
    """First run: build data/derived from data/cleaned (about 10-60 s). Cleaned datasets are never modified."""
    need = ["grid.npz", "waterbodies.npz", "srtm_30m.npy", "worldcover_10m.npy", "catalogue.json", "groundwater_evidence.json"]
    if all((DERIVED / n).exists() for n in need):
        return
    print("[ENVORA] data/derived is incomplete - running the data pipeline once ...", flush=True)
    from .. import pipeline
    pipeline.main()
    print("[ENVORA] pipeline finished.", flush=True)


ensure_derived()


def spa(request):
    idx = FRONTEND_DIST / "index.html"
    if idx.exists():
        return FileResponse(idx)
    return JSONResponse({"message": "ENVORA API is running. Build the frontend (npm run build) to serve the UI."})


all_routes = list(routes)
if FRONTEND_DIST.exists():
    all_routes.append(Mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets"))
all_routes.append(Route("/{path:path}", spa))

app = Starlette(routes=all_routes, middleware=[
    Middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]),
    Middleware(GZipMiddleware, minimum_size=1500)])
