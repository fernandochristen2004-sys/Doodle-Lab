"""Draw the test-set confusion matrix as an image for the README.

Reads results.json (written by train.py, also stored in the W&B artifact) and
saves docs/images/confusion_matrix.png. Each row is a true category; each cell
shows the share of that category's test drawings predicted as the column's
category, so the diagonal is per-class accuracy.

Usage (from the repo root):
    python ml/scripts/plot_confusion.py
"""

import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")  # save to file, no window needed
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    parser = argparse.ArgumentParser(description="Plot the confusion matrix from results.json.")
    parser.add_argument("--results", type=Path,
                        default=REPO_ROOT / "ml" / "checkpoints" / "results.json")
    parser.add_argument("--out", type=Path,
                        default=REPO_ROOT / "docs" / "images" / "confusion_matrix.png")
    args = parser.parse_args()

    results = json.loads(args.results.read_text())
    classes = results["classes"]
    counts = np.array(results["confusion_matrix"], dtype=float)
    share = counts / counts.sum(axis=1, keepdims=True)  # each row sums to 1

    n = len(classes)
    fig, ax = plt.subplots(figsize=(1.0 + 0.62 * n, 0.6 + 0.55 * n))
    ax.imshow(share, cmap="Blues", vmin=0, vmax=1)

    for i in range(n):
        for j in range(n):
            value = share[i, j] * 100
            if value < 0.5:
                continue  # keep the chart readable: hide near-zero cells
            color = "white" if share[i, j] > 0.5 else "#1f2937"
            ax.text(j, i, f"{value:.0f}" if value >= 10 else f"{value:.1f}",
                    ha="center", va="center", fontsize=8, color=color)

    ax.set_xticks(range(n), classes, rotation=45, ha="right", fontsize=9)
    ax.set_yticks(range(n), classes, fontsize=9)
    ax.set_xlabel("Predicted")
    ax.set_ylabel("True category")
    ax.set_title(f"Test-set confusion matrix (%), top-1 accuracy {results['test_top1']:.1%}",
                 fontsize=11)
    fig.tight_layout()

    args.out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(args.out, dpi=150)
    print(f"Saved {args.out}")


if __name__ == "__main__":
    main()
