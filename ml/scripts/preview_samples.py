"""Save a grid of random training images (one row per category) to look at.

Usage (from the repo root):
    python ml/scripts/preview_samples.py
"""

import argparse
from pathlib import Path

import matplotlib

matplotlib.use("Agg")  # save to file, no window needed
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    parser = argparse.ArgumentParser(description="Save a sample grid of the dataset.")
    parser.add_argument("--data", type=Path,
                        default=REPO_ROOT / "data" / "processed" / "quickdraw_28px.npz")
    parser.add_argument("--out", type=Path,
                        default=REPO_ROOT / "docs" / "images" / "sample_grid.png")
    parser.add_argument("--per-class", type=int, default=10)
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args()

    data = np.load(args.data)
    X, y, classes = data["X_train"], data["y_train"], data["classes"]
    rng = np.random.default_rng(args.seed)

    n_rows, n_cols = len(classes), args.per_class
    fig, axes = plt.subplots(n_rows, n_cols, figsize=(n_cols * 0.9, n_rows * 0.95))
    for row, name in enumerate(classes):
        picks = rng.choice(np.flatnonzero(y == row), size=n_cols, replace=False)
        for col, i in enumerate(picks):
            ax = axes[row, col]
            ax.imshow(X[i], cmap="gray_r", vmin=0, vmax=255)  # dark ink on white
            ax.set_xticks([])
            ax.set_yticks([])
            if col == 0:
                ax.set_ylabel(name, rotation=0, ha="right", va="center", fontsize=9)

    fig.suptitle(f"Quick, Draw! training samples ({X.shape[1]}x{X.shape[2]} px)")
    fig.tight_layout()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(args.out, dpi=120)
    print(f"Saved {args.out}")


if __name__ == "__main__":
    main()