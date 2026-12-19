"""Render the downloaded strokes into a train/val/test image dataset.

Reads every data/raw/*.ndjson file (one category each), renders each drawing
with ml/src/render.py, splits each class 80/10/10 into train/val/test, and
saves everything to one compressed .npz file.

Some Quick, Draw! categories are merged into one class (MERGE_INTO), because
kids draw many kinds of one thing: the game's "ball" class (named "circle") is
plain circles + soccer balls + basketballs, "boat" (named "sailboat") is
sailboats + speedboats + canoes + cruise ships, and "tree" includes palm trees.
A merged class takes an equal share from each source, so every class still has
the same number of drawings.

Usage (from the repo root):
    python ml/scripts/prepare_data.py                     # all drawings
    python ml/scripts/prepare_data.py --per-class 500     # small quick test
"""

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "ml" / "src"))  # so we can import render.py
from render import IMAGE_SIZE, render_strokes  # noqa: E402

# Quick, Draw! category -> the class it's trained as
MERGE_INTO = {
    "soccer ball": "circle",  # ball = circles + soccer balls + basketballs
    "basketball": "circle",
    "speedboat": "sailboat",  # boat = sailboats + speedboats + canoes + cruise ships
    "canoe": "sailboat",
    "cruise ship": "sailboat",
    "palm tree": "tree",  # tree = trees + palm trees
}


def count_lines(path: Path) -> int:
    with path.open(encoding="utf-8") as f:
        return sum(1 for _ in f)


def load_drawings(path: Path, limit: int | None) -> list:
    with path.open(encoding="utf-8") as f:
        drawings = [json.loads(line)["drawing"] for line in f]
    return drawings[:limit] if limit else drawings


def main() -> None:
    parser = argparse.ArgumentParser(description="Render strokes into an image dataset.")
    parser.add_argument("--raw", type=Path, default=REPO_ROOT / "data" / "raw")
    parser.add_argument("--out", type=Path, default=None,
                        help="output .npz (default data/processed/quickdraw_<size>px.npz)")
    parser.add_argument("--size", type=int, default=IMAGE_SIZE)
    parser.add_argument("--per-class", type=int, default=None,
                        help="drawings per class (default: the smallest category file)")
    parser.add_argument("--val-frac", type=float, default=0.1)
    parser.add_argument("--test-frac", type=float, default=0.1)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    files = sorted(args.raw.glob("*.ndjson"))
    if not files:
        sys.exit(f"No .ndjson files in {args.raw}. Run ml/scripts/download.py first.")
    # Group the files by the class they're trained as (a merged class has several)
    sources: dict[str, list[Path]] = {}
    for f in files:
        category = f.stem.replace("_", " ")
        sources.setdefault(MERGE_INTO.get(category, category), []).append(f)
    classes = sorted(sources)
    # Every class gets the same number of drawings: the smallest category file (30,000)
    per_class = args.per_class or min(count_lines(f) for f in files)
    out = args.out or REPO_ROOT / "data" / "processed" / f"quickdraw_{args.size}px.npz"

    rng = np.random.default_rng(args.seed)
    split_x = {"train": [], "val": [], "test": []}
    split_y = {"train": [], "val": [], "test": []}

    print(f"Rendering {len(classes)} classes at {args.size}x{args.size}")
    for label, name in enumerate(classes):
        start = time.time()
        paths = sources[name]
        # Equal share from each source: e.g. ball = 10,000 circles + 10,000 soccer balls + 10,000 basketballs
        share = per_class // len(paths)
        drawings = [d for p in paths for d in load_drawings(p, share)]

        images = np.stack([render_strokes(d, size=args.size) for d in drawings])

        # Split this class on its own, so every split has the same class balance
        order = rng.permutation(len(images))
        n_test = int(len(images) * args.test_frac)
        n_val = int(len(images) * args.val_frac)
        parts = {
            "test": order[:n_test],
            "val": order[n_test:n_test + n_val],
            "train": order[n_test + n_val:],
        }
        for split, idx in parts.items():
            split_x[split].append(images[idx])
            split_y[split].append(np.full(len(idx), label, dtype=np.int64))

        merged = f" (from {', '.join(p.stem.replace('_', ' ') for p in paths)})" if len(paths) > 1 else ""
        print(f"  {name:<16} {len(images):,} drawings{merged} in {time.time() - start:.0f}s")

    arrays = {}
    for split in ("train", "val", "test"):
        arrays[f"X_{split}"] = np.concatenate(split_x[split])
        arrays[f"y_{split}"] = np.concatenate(split_y[split])

    out.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out, classes=np.array(classes), **arrays)

    sizes = ", ".join(f"{s} {len(arrays['y_' + s]):,}" for s in ("train", "val", "test"))
    print(f"Saved {out} ({out.stat().st_size / 1e6:.0f} MB): {sizes}")


if __name__ == "__main__":
    main()
