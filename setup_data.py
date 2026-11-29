"""Extract the supplied ENVORA dataset ZIP(s) into data/cleaned (originals stay unmodified) and build data/derived.

Usage:  python setup_data.py path/to/ENVORA_cleaned_datasets.zip [more.zip ...]
If data/cleaned is already populated (as shipped in this project) just run:  python setup_data.py
"""
import sys, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CLEAN = ROOT / "data" / "cleaned"


def main(zips):
    for z in zips:
        print("extracting", z)
        with zipfile.ZipFile(z) as f:
            for m in f.namelist():
                parts = Path(m).parts
                if parts and parts[0] in ("ENVORA_cleaned_datasets", "cleaned", "ENVORA_Cleaned_Datasets"):
                    parts = parts[1:]
                if not parts or m.endswith("/"):
                    continue
                dst = CLEAN.joinpath(*parts)
                if dst.exists():
                    continue          # never overwrite a cleaned original
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(f.read(m))
    sys.path.insert(0, str(ROOT))
    from backend import pipeline
    pipeline.main()
    print("done - start the app with:  python run.py")


if __name__ == "__main__":
    main(sys.argv[1:])
