"""Score the exported model on your own labeled drawings.

Reads a my_drawings.json downloaded from the Doodle Lab test kit, renders every
drawing with ml/src/render.py, runs the exported ONNX model (the same file the
browser uses), and reports:
  - top-1 and top-3 accuracy on these drawings (vs the Quick, Draw! test set)
  - accuracy per object and every mistake
  - whether Python agrees with the prediction the browser made (a parity check
    on real drawings)
and saves an image grid of all drawings (green = correct, red = wrong).

Usage (from the repo root):
    python ml/scripts/eval_drawings.py data/eval/my_drawings.json
"""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

import matplotlib

matplotlib.use("Agg")  # save to file, no window needed
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "ml" / "src"))
from render import render_strokes  # noqa: E402

MODELS = REPO_ROOT / "frontend" / "public" / "models"


def softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - x.max(axis=1, keepdims=True))
    return e / e.sum(axis=1, keepdims=True)


def save_grid(images, titles, ok, path: Path, cols: int = 10) -> None:
    rows = (len(images) + cols - 1) // cols
    fig, axes = plt.subplots(rows, cols, figsize=(cols * 1.2, rows * 1.45), squeeze=False)
    for ax in axes.flat:
        ax.axis("off")
    for ax, img, title, good in zip(axes.flat, images, titles, ok):
        ax.imshow(img, cmap="gray_r", vmin=0, vmax=255)
        ax.set_title(title, fontsize=6.5, color="#15803d" if good else "#b91c1c")
    fig.suptitle("My drawings: true -> predicted (green = correct, red = wrong)", fontsize=10)
    fig.tight_layout()
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=130)
    print(f"Saved {path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate the model on labeled drawings.")
    parser.add_argument("drawings", type=Path, help="my_drawings.json from the test kit")
    parser.add_argument("--grid", type=Path,
                        default=REPO_ROOT / "docs" / "images" / "my_drawings_eval.png")
    args = parser.parse_args()

    meta = json.loads((MODELS / "sketch_cnn.json").read_text())
    classes = meta["classes"]
    session = ort.InferenceSession(str(MODELS / "sketch_cnn.onnx"),
                                   providers=["CPUExecutionProvider"])

    drawings = json.loads(args.drawings.read_text(encoding="utf-8"))["drawings"]
    drawings = [d for d in drawings if d["label"] in classes and d["strokes"]]
    if not drawings:
        sys.exit("No usable drawings in the file.")

    images = np.stack([render_strokes(d["strokes"]) for d in drawings])
    logits = session.run([meta["output"]["name"]],
                         {meta["input"]["name"]: images[:, None].astype(np.float32)})[0]
    probs = softmax(logits)
    top3 = np.argsort(-probs, axis=1)[:, :3]
    truth = np.array([classes.index(d["label"]) for d in drawings])

    top1_ok = top3[:, 0] == truth
    top3_ok = (top3 == truth[:, None]).any(axis=1)
    n = len(drawings)
    ref = meta.get("verification", {})
    print(f"\n{n} drawings")
    print(f"Top-1 accuracy: {top1_ok.mean():.1%}  ({top1_ok.sum()}/{n})"
          + (f"   vs Quick, Draw! test set {ref['onnx_test_top1']:.1%}" if "onnx_test_top1" in ref else ""))
    print(f"Top-3 accuracy: {top3_ok.mean():.1%}  ({top3_ok.sum()}/{n})"
          + (f"   vs Quick, Draw! test set {ref['onnx_test_top3']:.1%}" if "onnx_test_top3" in ref else ""))

    print("\nPer object:")
    counts = Counter(d["label"] for d in drawings)
    for c in classes:
        if counts[c]:
            hits = int(top1_ok[truth == classes.index(c)].sum())
            print(f"  {c:<16} {hits}/{counts[c]}")

    mistakes = [(d["label"], classes[top3[i, 0]], probs[i, top3[i, 0]])
                for i, d in enumerate(drawings) if not top1_ok[i]]
    if mistakes:
        print("\nMistakes (true -> predicted, confidence):")
        for true, pred, p in mistakes:
            print(f"  {true:<16} -> {pred:<16} {p:.0%}")

    browser = [(i, d["predicted"]) for i, d in enumerate(drawings) if d.get("predicted")]
    if browser:
        agree = sum(classes[top3[i, 0]] == pred for i, pred in browser)
        print(f"\nPython agrees with the browser's prediction on {agree}/{len(browser)} drawings")

    titles = [f"{d['label']}\n-> {classes[top3[i, 0]]} {probs[i, top3[i, 0]]:.0%}"
              for i, d in enumerate(drawings)]
    save_grid(images, titles, top1_ok, args.grid)


if __name__ == "__main__":
    main()
