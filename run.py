"""Start ENVORA: python run.py   (serves API + built frontend on http://127.0.0.1:8000)"""
import os, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
env = ROOT / ".env"
if env.exists():
    for line in env.read_text().splitlines():
        if line.strip() and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1); os.environ.setdefault(k.strip(), v.split("#")[0].strip())
import uvicorn
if __name__ == "__main__":
    uvicorn.run("backend.app.main:app", host=os.getenv("ENVORA_HOST", "127.0.0.1"), port=int(os.getenv("ENVORA_PORT", "8000")), reload=False)
