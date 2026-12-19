# ML experiment log

## Current model

`v3-23classes` (Run 3): **95.9% top-1, 99.4% top-3** on 69,000 test drawings, 23 classes.
On 117 of my own drawings: **87.2% top-1, 97.4% top-3** (see "Evaluation on my own drawings").
Exported to `frontend/public/models/sketch_cnn.onnx`.
Notebook: `ml/notebooks/doodle_lab_train.ipynb`.

---

## Run 3: v3-23classes (current)

**Why this run exists:** the game grew from 12 to 23 objects (more variety for testing with
children), and Week 1's evaluation showed the "ball" class needed real balls, not just circles.

**Changes from Run 2** (model, renderer and training settings unchanged):
- 11 new classes: flying saucer, train, sailboat (boat), fish, butterfly, cloud, tree, star,
  flower, sun, moon. Rocket was planned but isn't a Quick, Draw! category.
- Merged classes, so each game object covers the ways kids draw it, with an equal share from
  each source so every class still has 30,000 drawings:
  - circle (ball) = circle + soccer ball + basketball (10,000 each)
  - sailboat (boat) = sailboat + speedboat + canoe + cruise ship (7,500 each)
  - tree = tree + palm tree (15,000 each)
- Data: 23 classes x 30,000 = 690,000 drawings, 80/10/10 split (seed 42)

**Results:**
- **Test: 95.95% top-1, 99.42% top-3** (best epoch 15). Run 2 (12 classes): 97.22% / 99.70%.
  Almost twice the classes for 1.3 points of top-1.
- Per-class (worst): moon 85.7%, truck 89.6%, car 93.5%, train 93.7%
- Best: bicycle 98.8%, sun 98.7%, zigzag 98.4%, line 98.2%, fish 98.2%

**Top confusions** (of 3,000 test drawings each):
- moon -> circle 372
- truck -> car 149, car -> truck 143, train -> truck 117, truck -> train 94

**Notes:**
- Moon -> circle: many Quick, Draw! players drew a full moon, which is just a circle, so this is
  ambiguous even for a person. It's high-cost in the game (a moon stays in the sky, a ball
  bounces). Planned fix in the game logic: a "moon" that is a complete round circle is treated
  as a ball (kids' moons are usually crescents, and my 5 crescents were 5/5).
- Car/truck/train confusions are low-cost: all three are heavy wheeled vehicles in the game.
- Balloon/parachute, the high-cost pair from Run 2, is no longer in the top confusions.
- About 290k parameters (288k before) and still 1.16 MB: only the last layer grows with more classes.

**Export to ONNX:**
- 1.16 MB, opset 17
- ONNX vs PyTorch on all 69,000 test drawings: same prediction on 100.00%, max logit difference 2.3e-05
- Python CPU inference: 0.35 ms median per drawing
- 46 parity samples (2 per class): 45/46 correct; the browser matches Python on all of them (Vitest)

---

## Run 2: render-v2-28px (replaced by Run 3)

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
- These numbers are on Quick, Draw! data. For real drawings, see "Evaluation on my own drawings" below.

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

## Evaluation on my own drawings

117 drawings by me (5 per object, car and ball 6), drawn quickly like a player would, labeled
with the test kit and scored with `ml/scripts/eval_drawings.py` on the exported ONNX model.
File: `data/eval/my_drawings.json`. Grid: `docs/images/my_drawings_eval.png`.

### Run 3 (23 classes, current)

- **Top-1: 87.2% (102/117), top-3: 97.4% (114/117)** vs 95.9% / 99.4% on the Quick, Draw! test set
- **The original 12 objects: 91.9% (57/62)**, up from 88.7% with Run 2, despite the model
  having 23 classes to choose from
- **Ball: 6/6, up from 2/6.** Adding soccer balls and basketballs fixed the Week 1 label mismatch
- The 11 new objects: 81.8% (45/55). Weakest: tree 2/5, butterfly 3/5, fish 3/5, flying saucer 3/5
- Mistakes (true -> predicted, confidence):
  - tree -> star 61%, tree -> flying saucer 93%, tree -> butterfly 68%
  - butterfly -> airplane 68%, butterfly -> flower 96%
  - fish -> butterfly 84%, fish -> star 89%
  - flying saucer -> airplane 36%, flying saucer -> zigzag 39%
  - sailboat -> train 91%, airplane -> sailboat 77%, parachute -> tree 47%
  - skateboard -> cannon 61%, truck -> car 99%, zigzag -> star 100%
- 7 of the 15 mistakes had confidence under 70%, so the "is it X or Y?" prompt would catch them
- The browser's saved guesses were made with the old model when I drew, so "Python agrees with
  the browser" (54/117) isn't a parity check this time; parity is covered by the 46 Vitest samples.

**What I learned:**
- The gap between the dataset (95.9%) and my drawings (87.2%) is mostly in the new objects,
  where my drawings differ more from Quick, Draw!'s style (for example my trees were confused
  with stars, butterflies and flying saucers). Testing with children will show whether real
  players have the same gap, and stroke augmentation is the planned way to close it.
- Merging categories works: ball went from 2/6 to 6/6 without hurting the other classes.

### Run 2 (12 classes, replaced)

62 drawings by me (about 5 per object, drawn quickly, like a player would), labeled with the
test kit in the app and scored with `ml/scripts/eval_drawings.py` on the exported ONNX model
(Run 2). File: `data/eval/my_drawings.json`. Grid: `docs/images/my_drawings_eval.png`.

- **Top-1: 88.7% (55/62), top-3: 96.8% (60/62)** vs 97.2% / 99.7% on the Quick, Draw! test set
- Excluding "ball" (circle): 94.6% (53/56)
- Python agrees with the browser's prediction on 62/62 drawings (parity holds on real drawings)
- Per object: every object 5/5 (car 6/6) except circle 2/6, truck 3/5, skateboard 4/5
- Mistakes (true -> predicted, confidence):
  - circle -> parachute x4 (39%, 54%, 84%, 97%): all were balls with patterns inside
    (soccer ball, beach ball). Plain circles were 2/2 correct.
  - truck -> car x2 (59%, 98%)
  - skateboard -> cannon x1 (78%)

**Cause of the ball errors:** a label mismatch. The game shows this object as "ball", so
people draw real balls, but the training class is Quick, Draw! "circle" (plain circles). A
round shape with lines inside looks like a parachute canopy to the model.

**Other findings:**
- The other 3 mistakes match the confusion matrix (truck/car, skateboard/cannon), so the
  test-set analysis predicted behavior on new drawings.
- 3 of the 7 mistakes had confidence < 70%, so the "is it X or Y?" prompt would catch them.
- 62 drawings is a small sample: an early sanity check, not a final number. The real
  measurement will use player drawings.

**Fix planned:** add Quick, Draw! "soccer ball" and "basketball" as extra training data
mapped to "ball".

---

## Next experiments

- ~~Add Quick, Draw! "soccer ball" + "basketball" as extra training data for "ball"~~ done in Run 3 (ball 2/6 -> 6/6)
- Measure accuracy on children's drawings (the planned test with 20 kids)
- 64x64 input (detailed drawings like bicycles smudge at 28x28)
- Wider model (`--width 48`)
- Stroke augmentation (jitter, rotation, dropped strokes) to reduce overfitting
  and handle messier real drawings