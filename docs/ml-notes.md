# ML experiment log

## Current model

`render-v2-28px` (Run 2): **97.2% top-1, 99.7% top-3** on 36,000 test drawings.
Exported to `frontend/public/models/sketch_cnn.onnx`.
Notebook: `ml/notebooks/doodle_lab_train.ipynb`.

---

## Run 2: render-v2-28px (current)

**Why this run exists:** while porting the image renderer to TypeScript for the
browser, I found that PIL's line drawing (used in Run 1) can't be reproduced in a
browser. A portable version differed from PIL on ~15% of pixels (mean difference
~2 of 255), so the browser would have fed the model slightly different images
than it was trained on.

**Change:** replaced PIL drawing with a plain-maths rasterizer (a high-res pixel is
ink if its center is within the line radius of a stroke segment), implemented
identically in Python (`ml/src/render.py`) and TypeScript (`frontend/src/ml/render.ts`).
Integer rounding when averaging 8x8 blocks, so both languages give the same values.

**Verification:** Python and TypeScript produce identical pixels on 2,004 random
drawings and on 24 real parity samples (Vitest). TypeScript renders a drawing in ~0.4 ms.

**Setup** (same as Run 1, only the renderer changed):
- Data: Quick, Draw! simplified strokes, 12 categories x 30,000 drawings, 80/10/10 split (seed 42)
- Model: SketchCNN, 3 conv blocks, 288,428 params, 1.17 MB checkpoint
- Training: 15 epochs, AdamW + OneCycle (max lr 3e-3), batch 512, T4 GPU, ~29 s/epoch

**Results:**
- **Test: 97.22% top-1, 99.70% top-3** (best epoch 14). Run 1 was 97.24% / 99.69%: no accuracy lost.
- Per-class (worst): truck 92.2%, car 94.4%, cannon 96.4%, skateboard 96.8%
- Best: circle 98.9%, bicycle 98.9%, airplane 98.7%, helicopter 98.7%, line 98.7%

**Top confusions** (of 3,000 test drawings each):
- truck -> car 179, car -> truck 146 (about a third of all errors)
- hot air balloon -> parachute 66, parachute -> hot air balloon 56
- skateboard -> cannon 50

**Export to ONNX:**
- 1.16 MB, opset 17, dynamic batch size
- ONNX vs PyTorch on all 36,000 test drawings: same prediction on 100.00%, max logit difference 1.9e-05
- ONNX test accuracy: 97.22% top-1, 99.70% top-3 (same as PyTorch)
- Python CPU inference (onnxruntime): 0.36 ms median per drawing (browser timing measured separately)
- 24 parity samples (2 per class): 24/24 correct
- Browser inference (ONNX Runtime Web, WebAssembly, 1 thread, production build, my laptop):
  ~2.5 ms median, 95th percentile 2.9–3.7 ms (200 runs after 20 warm-ups, several repeats)
  
**Notes:**
- Mild overfitting: train acc reached 99.3% while val loss flattened after epoch ~9.
  Candidate fix: stroke augmentation.
- Car/truck confusion is low-cost in the game (both are wheeled vehicles).
  Treated as one class, accuracy would be ~98.1%.
- Balloon/parachute confusion is high-cost (opposite behaviors). Plan: when the
  model isn't confident, let the player pick from the top-2 guesses.
- Smaller two-way confusions: cannon <-> skateboard (1.4% / 1.7%) and line <-> zigzag (0.7% each).
  Line/zigzag is rare but high-cost in the game (ramp vs spring).
- These numbers are on Quick, Draw! data. Accuracy on real player drawings will be
  measured separately.

**Lesson:** preprocessing must be identical in training and production. Test it
with exact parity tests instead of assuming it.

---

## Run 1: baseline-28px (replaced by Run 2)

W&B runs: `baseline-28px` and `baseline-28px-v2` (identical setup, run twice).
Used PIL to draw strokes, which the browser can't reproduce exactly (see Run 2).

- **Test: 97.24% top-1, 99.69% top-3** (best epoch 15)
- Reproducibility: the two runs got 97.23% / 99.70% and 97.24% / 99.69%
- Same weak classes and confusions as Run 2 (truck/car, balloon/parachute, skateboard/cannon)
- Exported to ONNX: identical predictions to PyTorch on 100.00% of test drawings,
  max logit difference 1.7e-05, 0.33 ms per drawing on CPU (Python)

---

## Next experiments

- 64x64 input (detailed drawings like bicycles smudge at 28x28)
- Wider model (`--width 48`)
- Stroke augmentation (jitter, rotation, dropped strokes) to reduce overfitting
  and handle messier real drawings