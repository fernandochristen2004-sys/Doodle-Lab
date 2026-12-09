"""Train the sketch classifier and track the run in Weights & Biases.

Loads the .npz made by prepare_data.py, trains SketchCNN, keeps the checkpoint
with the best validation accuracy, then reports test accuracy (top-1, top-3),
per-class accuracy and a confusion matrix.

Usage (from the repo root, on Colab with a GPU):
    python ml/scripts/train.py
    python ml/scripts/train.py --epochs 20 --width 48 --run-name wider
    python ml/scripts/train.py --epochs 1 --no-wandb      # quick smoke test
"""

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "ml" / "src"))
from model import SketchCNN, count_parameters  # noqa: E402


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Train the Doodle Lab sketch CNN.")
    p.add_argument("--data", type=Path,
                   default=REPO_ROOT / "data" / "processed" / "quickdraw_28px.npz")
    p.add_argument("--out", type=Path, default=REPO_ROOT / "ml" / "checkpoints")
    p.add_argument("--epochs", type=int, default=15)
    p.add_argument("--batch-size", type=int, default=512)
    p.add_argument("--lr", type=float, default=3e-3)
    p.add_argument("--weight-decay", type=float, default=1e-4)
    p.add_argument("--width", type=int, default=32, help="channels in the first conv block")
    p.add_argument("--dropout", type=float, default=0.3)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--project", default="doodle-lab")
    p.add_argument("--run-name", default=None)
    p.add_argument("--no-wandb", action="store_true", help="don't log to W&B")
    return p.parse_args()


def load_split(data, split: str, device: torch.device):
    """Move a whole split onto the device once; it's small enough (~230 MB for train)."""
    x = torch.from_numpy(data[f"X_{split}"]).unsqueeze(1).to(device)  # (N, 1, 28, 28) uint8
    y = torch.from_numpy(data[f"y_{split}"]).to(device)
    return x, y


@torch.no_grad()
def evaluate(model, x, y, batch_size: int):
    """Return loss, top-1 accuracy, top-3 accuracy and all predictions."""
    model.eval()
    total_loss, top1, top3, preds = 0.0, 0, 0, []
    for i in range(0, len(y), batch_size):
        xb, yb = x[i:i + batch_size].float(), y[i:i + batch_size]
        logits = model(xb)
        total_loss += F.cross_entropy(logits, yb, reduction="sum").item()
        best3 = logits.topk(3, dim=1).indices
        top1 += (best3[:, 0] == yb).sum().item()
        top3 += (best3 == yb.unsqueeze(1)).any(dim=1).sum().item()
        preds.append(best3[:, 0])
    n = len(y)
    return total_loss / n, top1 / n, top3 / n, torch.cat(preds)


def main() -> None:
    args = parse_args()
    torch.manual_seed(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Device: {device}")

    data = np.load(args.data)
    classes = [str(c) for c in data["classes"]]
    x_train, y_train = load_split(data, "train", device)
    x_val, y_val = load_split(data, "val", device)
    x_test, y_test = load_split(data, "test", device)
    print(f"Classes ({len(classes)}): {', '.join(classes)}")
    print(f"Train {len(y_train):,} | val {len(y_val):,} | test {len(y_test):,}")

    model = SketchCNN(len(classes), width=args.width, dropout=args.dropout).to(device)
    n_params = count_parameters(model)
    print(f"Model parameters: {n_params:,}")

    steps_per_epoch = (len(y_train) + args.batch_size - 1) // args.batch_size
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr,
                                  weight_decay=args.weight_decay)
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, max_lr=args.lr, epochs=args.epochs, steps_per_epoch=steps_per_epoch)

    config = {**{k: str(v) if isinstance(v, Path) else v for k, v in vars(args).items()},
              "num_classes": len(classes), "classes": classes, "params": n_params,
              "image_size": int(x_train.shape[-1]), "train_size": len(y_train)}
    run = None
    if not args.no_wandb:
        import wandb
        run = wandb.init(project=args.project, name=args.run_name, config=config)

    args.out.mkdir(parents=True, exist_ok=True)
    best_path = args.out / "best.pt"
    best_val_acc = 0.0

    for epoch in range(1, args.epochs + 1):
        model.train()
        start = time.time()
        order = torch.randperm(len(y_train), device=device)
        run_loss, run_correct = 0.0, 0
        for i in range(0, len(order), args.batch_size):
            idx = order[i:i + args.batch_size]
            xb, yb = x_train[idx].float(), y_train[idx]
            logits = model(xb)
            loss = F.cross_entropy(logits, yb)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            optimizer.step()
            scheduler.step()
            run_loss += loss.item() * len(yb)
            run_correct += (logits.argmax(1) == yb).sum().item()

        train_loss = run_loss / len(y_train)
        train_acc = run_correct / len(y_train)
        val_loss, val_acc, val_top3, _ = evaluate(model, x_val, y_val, args.batch_size)
        secs = time.time() - start
        print(f"Epoch {epoch:>2}/{args.epochs}  train loss {train_loss:.3f} acc {train_acc:.3f}"
              f"  |  val loss {val_loss:.3f} acc {val_acc:.3f} top3 {val_top3:.3f}  ({secs:.0f}s)")
        if run:
            run.log({"epoch": epoch, "train/loss": train_loss, "train/acc": train_acc,
                     "val/loss": val_loss, "val/acc": val_acc, "val/top3": val_top3,
                     "lr": scheduler.get_last_lr()[0]})

        if val_acc > best_val_acc:
            best_val_acc = val_acc
            torch.save({"state_dict": model.state_dict(), "classes": classes,
                        "config": config, "epoch": epoch, "val_acc": val_acc}, best_path)

    # ---- Final test on the best checkpoint (test data is only touched here) ----
    checkpoint = torch.load(best_path, map_location=device)
    model.load_state_dict(checkpoint["state_dict"])
    test_loss, test_acc, test_top3, test_preds = evaluate(model, x_test, y_test, args.batch_size)
    print(f"\nBest epoch {checkpoint['epoch']} (val acc {checkpoint['val_acc']:.3f})")
    print(f"TEST  top-1 {test_acc:.4f}  top-3 {test_top3:.4f}  loss {test_loss:.3f}")

    y_true = y_test.cpu().numpy()
    y_pred = test_preds.cpu().numpy()
    confusion = np.zeros((len(classes), len(classes)), dtype=np.int64)
    np.add.at(confusion, (y_true, y_pred), 1)
    per_class = confusion.diagonal() / confusion.sum(axis=1)

    print("\nPer-class test accuracy (worst first):")
    for i in np.argsort(per_class):
        row = confusion[i].copy()
        row[i] = 0
        mixed = classes[int(row.argmax())] if row.any() else "-"
        print(f"  {classes[i]:<16} {per_class[i]:.3f}   most often mistaken for: {mixed}")

    results = {"test_top1": test_acc, "test_top3": test_top3, "test_loss": test_loss,
               "best_epoch": checkpoint["epoch"], "best_val_acc": checkpoint["val_acc"],
               "per_class_acc": dict(zip(classes, per_class.round(4).tolist())),
               "confusion_matrix": confusion.tolist(), "classes": classes}
    (args.out / "results.json").write_text(json.dumps(results, indent=2))
    print(f"\nSaved {best_path} and {args.out / 'results.json'}")

    if run:
        import wandb
        run.summary.update({"test/top1": test_acc, "test/top3": test_top3,
                            "test/loss": test_loss, "best_epoch": checkpoint["epoch"]})
        run.log({
            "test/confusion_matrix": wandb.plot.confusion_matrix(
                y_true=y_true.tolist(), preds=y_pred.tolist(), class_names=classes),
            "test/per_class_acc": wandb.Table(
                columns=["class", "accuracy"],
                data=[[c, float(a)] for c, a in zip(classes, per_class)]),
        })
        artifact = wandb.Artifact("sketch-cnn", type="model",
                                  metadata={"test_top1": test_acc, "test_top3": test_top3})
        artifact.add_file(str(best_path))
        artifact.add_file(str(args.out / "results.json"))
        run.log_artifact(artifact)
        run.finish()


if __name__ == "__main__":
    main()