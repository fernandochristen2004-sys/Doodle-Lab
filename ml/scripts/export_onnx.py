"""Export the trained sketch classifier to ONNX for the browser, and verify it.

Steps:
  1. load the PyTorch checkpoint (ml/checkpoints/best.pt)
  2. export it to ONNX (frontend/public/models/sketch_cnn.onnx)
  3. check ONNX and PyTorch agree on the whole test set
  4. time ONNX inference on this machine's CPU
  5. write sketch_cnn.json (class names, input format, render settings, results)
  6. write parity samples: real drawings with the exact pixels and probabilities
     the browser must reproduce (used to test the TypeScript port on Day 5)

Usage (from the repo root):
    python ml/scripts/export_onnx.py
"""

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "ml" / "src"))
import render  # noqa: E402
from model import SketchCNN  # noqa: E402

INPUT_NAME, OUTPUT_NAME = "pixels", "logits"


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Export the sketch CNN to ONNX and verify it.")
    p.add_argument("--checkpoint", type=Path, default=REPO_ROOT / "ml" / "checkpoints" / "best.pt")
    p.add_argument("--data", type=Path,
                   default=REPO_ROOT / "data" / "processed" / "quickdraw_28px.npz")
    p.add_argument("--raw", type=Path, default=REPO_ROOT / "data" / "raw")
    p.add_argument("--out-dir", type=Path, default=REPO_ROOT / "frontend" / "public" / "models")
    p.add_argument("--fixtures", type=Path,
                   default=REPO_ROOT / "frontend" / "src" / "ml" / "parity_samples.json")
    p.add_argument("--samples-per-class", type=int, default=2)
    p.add_argument("--opset", type=int, default=17)
    return p.parse_args()


def softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - x.max(axis=1, keepdims=True))
    return e / e.sum(axis=1, keepdims=True)


def main() -> None:
    args = parse_args()
    if not args.checkpoint.exists():
        sys.exit(f"Checkpoint not found: {args.checkpoint}\n"
                 "Download best.pt from W&B (artifact sketch-cnn -> Files) into ml/checkpoints/.")

    # ---- 1. Load the PyTorch model ----
    ckpt = torch.load(args.checkpoint, map_location="cpu")
    cfg, classes = ckpt["config"], ckpt["classes"]
    size = int(cfg.get("image_size", render.IMAGE_SIZE))
    model = SketchCNN(len(classes), width=cfg["width"], dropout=cfg["dropout"])
    model.load_state_dict(ckpt["state_dict"])
    model.eval()
    print(f"Loaded {args.checkpoint.name}: {len(classes)} classes, epoch {ckpt['epoch']}, "
          f"val acc {ckpt['val_acc']:.4f}")

    # ---- 2. Export to ONNX (one self-contained file, any batch size) ----
    args.out_dir.mkdir(parents=True, exist_ok=True)
    onnx_path = args.out_dir / "sketch_cnn.onnx"
    dummy = torch.zeros(1, 1, size, size)
    torch.onnx.export(
        model, (dummy,), str(onnx_path),
        input_names=[INPUT_NAME], output_names=[OUTPUT_NAME],
        dynamic_axes={INPUT_NAME: {0: "batch"}, OUTPUT_NAME: {0: "batch"}},
        opset_version=args.opset, dynamo=False,
    )
    onnx_model = onnx.load(str(onnx_path))
    onnx.checker.check_model(onnx_model)
    onnx.save_model(onnx_model, str(onnx_path), save_as_external_data=False)
    size_mb = onnx_path.stat().st_size / 1e6
    print(f"Exported {onnx_path} ({size_mb:.2f} MB, opset {args.opset})")

    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])

    def onnx_logits(pixels: np.ndarray) -> np.ndarray:
        return session.run([OUTPUT_NAME], {INPUT_NAME: pixels.astype(np.float32)})[0]

    # ---- 3. Check ONNX == PyTorch on the test set ----
    results = {}
    if args.data.exists():
        data = np.load(args.data)
        x_test = data["X_test"][:, None, :, :].astype(np.float32)
        y_test = data["y_test"]
        torch_out, onnx_out = [], []
        with torch.no_grad():
            for i in range(0, len(y_test), 1024):
                batch = x_test[i:i + 1024]
                torch_out.append(model(torch.from_numpy(batch)).numpy())
                onnx_out.append(onnx_logits(batch))
        torch_out, onnx_out = np.concatenate(torch_out), np.concatenate(onnx_out)
        max_diff = float(np.abs(torch_out - onnx_out).max())
        agree = float((torch_out.argmax(1) == onnx_out.argmax(1)).mean())
        top3 = np.argsort(-onnx_out, axis=1)[:, :3]
        results = {
            "onnx_test_top1": float((onnx_out.argmax(1) == y_test).mean()),
            "onnx_test_top3": float((top3 == y_test[:, None]).any(1).mean()),
            "torch_test_top1": float((torch_out.argmax(1) == y_test).mean()),
            "max_abs_logit_diff": max_diff,
            "prediction_agreement": agree,
            "test_size": int(len(y_test)),
        }
        print(f"Test set ({len(y_test):,}): PyTorch top-1 {results['torch_test_top1']:.4f} | "
              f"ONNX top-1 {results['onnx_test_top1']:.4f} top-3 {results['onnx_test_top3']:.4f}")
        print(f"Same prediction on {agree:.2%} of drawings, max logit difference {max_diff:.2e}")
        if agree < 0.999 or max_diff > 1e-3:
            print("WARNING: ONNX and PyTorch disagree more than expected!")
    else:
        print(f"(No {args.data.name} found, skipping the test-set comparison.)")

    # ---- 4. Time single-drawing inference on this CPU ----
    one = np.zeros((1, 1, size, size), dtype=np.float32)
    for _ in range(20):
        onnx_logits(one)  # warm-up
    times = []
    for _ in range(300):
        start = time.perf_counter()
        onnx_logits(one)
        times.append((time.perf_counter() - start) * 1000)
    results["python_cpu_latency_ms_median"] = float(np.median(times))
    print(f"ONNX inference on this CPU (Python): median {np.median(times):.3f} ms per drawing")

    # ---- 5. Metadata the browser needs ----
    meta = {
        "model_file": onnx_path.name,
        "classes": classes,
        "input": {"name": INPUT_NAME, "shape": [1, 1, size, size], "dtype": "float32",
                  "range": "0-255, ink = 255, background = 0"},
        "output": {"name": OUTPUT_NAME, "note": "raw logits; apply softmax for probabilities"},
        "render": {"image_size": size, "scale": render.SCALE, "padding": render.PADDING,
                   "line_width": render.LINE_WIDTH},
        "source": {"checkpoint_epoch": ckpt["epoch"], "val_acc": ckpt["val_acc"],
                   "params": cfg.get("params"), "width": cfg["width"]},
        "verification": results,
        "opset": args.opset,
        "size_mb": round(size_mb, 3),
    }
    meta_path = args.out_dir / "sketch_cnn.json"
    meta_path.write_text(json.dumps(meta, indent=2))
    print(f"Wrote {meta_path}")

    # ---- 6. Parity samples for testing the TypeScript port ----
    samples = []
    for label, name in enumerate(classes):
        path = args.raw / f"{name.replace(' ', '_')}.ndjson"
        if not path.exists():
            continue
        with path.open(encoding="utf-8") as f:
            for _, line in zip(range(args.samples_per_class), f):
                strokes = json.loads(line)["drawing"]
                pixels = render.render_strokes(strokes, size=size)
                probs = softmax(onnx_logits(pixels[None, None].astype(np.float32)))[0]
                samples.append({
                    "label": name,
                    "strokes": strokes,
                    "pixels": pixels.flatten().tolist(),
                    "probs": [round(float(p), 6) for p in probs],
                    "predicted": classes[int(probs.argmax())],
                })
    if samples:
        args.fixtures.parent.mkdir(parents=True, exist_ok=True)
        args.fixtures.write_text(json.dumps({"classes": classes, "image_size": size,
                                             "samples": samples}))
        correct = sum(s["predicted"] == s["label"] for s in samples)
        print(f"Wrote {len(samples)} parity samples to {args.fixtures} "
              f"({correct}/{len(samples)} predicted correctly)")
    else:
        print(f"(No raw .ndjson files in {args.raw}, skipping parity samples.)")


if __name__ == "__main__":
    main()