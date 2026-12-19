"""Download Quick, Draw! stroke data for Doodle Lab.

Streams each category's "simplified" .ndjson file from Google's public bucket
and keeps only the first N drawings that the original game recognized, so we
never have to download the full (very large) files.

Usage (from the repo root):
    python ml/scripts/download.py                         # all categories, 30k each
                                                          # (categories already downloaded are skipped)
    python ml/scripts/download.py --limit 100 --categories car   # quick test

Data: Google Creative Lab, Quick, Draw! dataset (CC BY 4.0).
"""

import argparse
import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

BASE_URL = "https://storage.googleapis.com/quickdraw_dataset/full/simplified/"

# Quick, Draw! category -> what it becomes in Doodle Lab
CATEGORIES = {
    "car": "vehicle (wheels)",
    "truck": "heavy vehicle (wheels)",
    "bicycle": "light vehicle (wheels)",
    "skateboard": "rolling board",
    "airplane": "glider (wings)",
    "helicopter": "hovering flyer",
    "hot air balloon": "floats upward",
    "parachute": "slow fall",
    "cannon": "launcher",
    "circle": "ball",
    "zigzag": "spring",
    "line": "ramp / platform",
    # Week 3: eight more objects for more variety (rocket isn't in Quick, Draw!)
    "flying saucer": "hovers, tractor beam",
    "train": "heavy, unstoppable",
    "sailboat": "boat, glides",
    "fish": "swims in a wave",
    "butterfly": "flutters",
    "cloud": "bouncy cloud in the sky",
    "tree": "fixed bumper",
    "star": "pinball bumper",
    # Scenery kids draw all the time. Without these, a sun (a circle with rays) would be
    # recognized as a ball or a star and bounce around the level.
    "flower": "planted, sways",
    "sun": "stays in the sky",
    "moon": "stays in the sky",
    # Extra training data: kids draw many kinds of one thing. prepare_data.py merges
    # these into one class each (see MERGE_INTO there).
    "soccer ball": "ball (merged into circle)",
    "basketball": "ball (merged into circle)",
    "speedboat": "boat (merged into sailboat)",
    "canoe": "boat (merged into sailboat)",
    "cruise ship": "boat (merged into sailboat)",
    "palm tree": "tree (merged into tree)",
}

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = REPO_ROOT / "data" / "raw"


def count_lines(path: Path) -> int:
    with path.open(encoding="utf-8") as f:
        return sum(1 for _ in f)


def download_category(name: str, out_dir: Path, limit: int) -> None:
    out_path = out_dir / f"{name.replace(' ', '_')}.ndjson"
    if out_path.exists() and count_lines(out_path) >= limit:
        print(f"  {name:<16} already have {limit:,} drawings, skipping")
        return

    url = BASE_URL + urllib.parse.quote(name) + ".ndjson"
    tmp_path = out_path.with_suffix(".part")
    kept = seen = 0
    start = time.time()

    with urllib.request.urlopen(url, timeout=60) as resp, tmp_path.open(
        "w", encoding="utf-8", newline="\n"
    ) as out:
        for raw_line in resp:
            seen += 1
            record = json.loads(raw_line)
            if not record.get("recognized"):
                continue  # skip drawings the original game couldn't guess
            out.write(
                json.dumps(
                    {
                        "key_id": record["key_id"],
                        "word": record["word"],
                        "drawing": record["drawing"],
                    }
                )
                + "\n"
            )
            kept += 1
            if kept % 5000 == 0:
                print(f"  {name:<16} {kept:,}/{limit:,}", end="\r")
            if kept >= limit:
                break

    tmp_path.replace(out_path)  # only "finish" the file once it's complete
    secs = time.time() - start
    print(f"  {name:<16} kept {kept:,} of {seen:,} drawings in {secs:.0f}s   ")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--limit", type=int, default=30_000,
                        help="drawings to keep per category (default 30000)")
    parser.add_argument("--categories", nargs="+", default=list(CATEGORIES),
                        help="subset of categories, e.g. --categories car 'hot air balloon'")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT,
                        help="output folder (default data/raw)")
    args = parser.parse_args()

    args.out.mkdir(parents=True, exist_ok=True)
    print(f"Saving to {args.out}")
    for name in args.categories:
        try:
            download_category(name, args.out, args.limit)
        except Exception as exc:  # keep going if one category fails
            print(f"  {name:<16} FAILED: {exc}")


if __name__ == "__main__":
    main()
