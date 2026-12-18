# Doodle Lab

**A hand-drawn physics game for kids: draw a car, a balloon or a cannon, and it comes to life.**
An AI model trained from scratch recognizes what you drew, right in your browser, and *how* you drew
it changes how it behaves: big wheels drive faster, a bigger balloon rises faster, a longer cannon fires further.

![A car with big wheels races a car with small wheels: the big wheels win](docs/images/big_vs_small_wheels.gif)

> 🚧 **Work in progress (end of week 2 of 4).** Drawing, recognition and physics for 12 objects work today.
> Next: 8 more objects, sounds and effects, then testing with 20 children. See the [roadmap](#roadmap).

---

## What works today

![Drawing a car and the model recognizing it](docs/images/demo_predict.gif)

- **Draw** with a mouse, finger or stylus. Draw several things at once: pieces that don't touch become
  separate objects, and long straight lines become ramps, even with a car drawn standing on them
- **The AI recognizes 12 objects** in the browser: car, truck, bicycle, skateboard, ball, hot air balloon,
  parachute, ramp, spring, cannon, airplane and helicopter
- **Press Play and they come alive, and the parts you draw matter:**

| Object | What it does | What your drawing changes |
|---|---|---|
| 🚗 🚚 🚲 Car, truck, bicycle | Drive on motorized wheels with suspension | Bigger wheels drive faster; lumpy wheels ride bumpy |
| 🛹 Skateboard | Rolls freely down slopes | Wheel size, and how flat the board is |
| ⚽ Ball | Rolls and bounces | Bigger balls are heavier |
| 🎈 Hot air balloon | Floats up and stays upright | A bigger envelope lifts more strongly |
| 🪂 Parachute | Drifts down slowly, swaying | A wider canopy falls more slowly |
| 📐 Ramp | Stays where you drew it | Its angle and length shape the level |
| 🌀 Spring | Launches whatever lands on it | More zigzags and a taller spring launch higher |
| 💥 Cannon | Tap it to fire along the barrel | The barrel's direction is the aim; longer fires faster |
| 🚁 Helicopter | Its drawn rotor spins, then it lifts off | A bigger rotor climbs faster |
| ✈️ Airplane | Glides forward | Bigger wings glide further |

- **Your own doodle moves:** the game draws your actual strokes in a hand-drawn style, so wheels
  visibly roll and a helicopter's rotor spins exactly as you drew it. A *Physics view* switch shows
  what the physics engine sees instead
- **Runs entirely in the browser:** no server and no account, and drawings aren't sent anywhere

## Key numbers

| | |
|---|---|
| Test accuracy (Quick, Draw!, 36,000 drawings) | **97.2% top-1 · 99.7% top-3** |
| Accuracy on my own 62 drawings | **88.7% top-1 · 96.8% top-3** ([details](#real-drawings-vs-the-dataset-first-check)) |
| Inference in the browser | **~2.5 ms** per drawing (median of 200 runs, laptop) |
| Model size | **1.16 MB** (288k parameters, trained from scratch) |
| Wheels found in my vehicle drawings | **19 / 21** |
| My vehicles that drive without tipping over | **15 / 16** |
| Automated tests | **213**, including browser-vs-Python parity and reports on my own drawings |

## How it works

```mermaid
flowchart LR
    subgraph Training ["Training (Python, Colab GPU)"]
        A[Quick, Draw! strokes<br/>12 x 30,000] --> B[render.py<br/>strokes to 28x28]
        B --> C[SketchCNN<br/>PyTorch, W&B tracked]
        C --> D[export to ONNX<br/>+ parity checks]
    end
    subgraph Browser ["In the browser (TypeScript)"]
        E[Player draws] --> S[split into objects<br/>and ramps]
        S --> F[render.ts<br/>same algorithm]
        F --> G[ONNX Runtime Web<br/>~2.5 ms]
        G --> P[find parts<br/>wheels, rotor, barrel...]
        P --> Q[Planck.js physics<br/>+ hand-drawn look]
    end
    D -- sketch_cnn.onnx --> G
```

### Recognizing the drawing

1. **Data:** 30,000 drawings per object from Google's [Quick, Draw!](https://github.com/googlecreativelab/quickdraw-dataset)
   dataset, kept as **pen strokes** rather than images, so training and the game prepare drawings the same way.
2. **Rendering:** each drawing is centered, scaled and drawn as a 28×28 image. The algorithm is
   plain geometry, implemented identically in Python and TypeScript, and tests prove both produce
   the **same pixels**.
3. **Model:** a small CNN (3 convolutional blocks, 288k parameters) trained from scratch on a free
   Colab T4 GPU in about 8 minutes, with experiments tracked in Weights & Biases.
4. **Export:** converted to ONNX and checked against PyTorch on all 36,000 test drawings
   (100% identical predictions).
5. **Browser:** ONNX Runtime Web (WebAssembly) runs the model on the player's device.

### Bringing it to life

1. **Splitting:** strokes are grouped by the gaps between them, so one drawing can hold several objects.
   A long, nearly straight line much wider than anything touching it becomes a fixed ramp.
2. **Shapes:** strokes are simplified, closed loops are filled and split into convex pieces, and open
   lines become thin capsules, so the physics body matches the drawing.
3. **Parts:** geometry finds the parts that matter. Wheels are found by fitting circles (least squares)
   to loops at the bottom of the drawing; a balloon's envelope is its biggest loop; a cannon's barrel is
   its longest stroke, firing out of its higher end; a helicopter's rotor is whatever sits on top of the cabin.
4. **Physics:** [Planck.js](https://piqnt.com/planck.js/) (a JavaScript port of Box2D) with a fixed 1/60 s
   timestep, so the same drawing always gives the same result. Wheels are motorized joints with
   suspension; lift, drag and launches are small forces applied every step.
5. **Drawing:** each player's strokes are stored in their body's own coordinates and redrawn every frame
   with [Rough.js](https://roughjs.com/) for a hand-drawn look. Each sketch is generated once with a fixed
   seed, so it never jitters.

## What the model gets wrong

![Confusion matrix](docs/images/confusion_matrix.png)

Most mistakes are between objects people draw alike: **truck ↔ car** (about a third of all
errors), **hot air balloon ↔ parachute** and **skateboard ↔ cannon**. Not every mistake costs the
same in the game. Car vs truck hardly matters, since both are wheeled vehicles, but balloon vs
parachute does: one floats up, the other falls. So when the model is unsure, the game asks the
player to pick from its top guesses instead of guessing wrong.

<details>
<summary>Training data samples</summary>

![Sample training drawings](docs/images/sample_grid.png)

</details>

## Real drawings vs the dataset (first check)

I drew 62 test drawings myself (5 per object, quickly, like a player would) and scored the model
on them with `ml/scripts/eval_drawings.py`:

| | Top-1 | Top-3 |
|---|---|---|
| Quick, Draw! test set | 97.2% | 99.7% |
| My 62 drawings | **88.7%** | **96.8%** |
| My drawings, excluding "ball" | 94.6% | – |

![My drawings, green = correct, red = wrong](docs/images/my_drawings_eval.png)

**What I learned:** 4 of the 7 mistakes were balls with patterns inside, predicted as parachutes.
The game calls this object a *ball*, so I drew soccer and beach balls, but the model learned from
Quick, Draw!'s *circle* category, which is plain circles. That's a label mismatch rather than a model
weakness, and real players will make it too. Fix planned for the week 3 retraining: add Quick, Draw!'s
*soccer ball* and *basketball* categories as "ball". The other 3 mistakes (truck to car, skateboard to
cannon) are the same look-alikes the confusion matrix predicted. The browser and Python agreed on all 62
predictions.

## Engineering highlights

- **Found and fixed a train/production mismatch before it shipped:** the original renderer (PIL)
  couldn't be reproduced in a browser, and about 15% of pixels differed. I replaced it with a
  portable algorithm, retrained (no accuracy lost: 97.24% to 97.22%), and added exact parity tests.
- **Measured on real drawings, not just neat test shapes:** every detector is checked by a report on my
  own drawings. Wheel detection went from 5/21 to 19/21 after I replaced a simple roundness check with
  circle fitting, and messy zigzags launching springs sideways were only caught by real drawings.
- **Every playtest bug gets a regression test first:** an open helicopter cabin that made the whole
  helicopter spin, or a ramp merged with a truck and a spring standing on it. Each test is checked to
  fail on the old code before the fix.
- **Deterministic physics:** fixed timestep, no randomness in the simulation, and tests that run the same
  scene twice and compare every position.
- **Verified at every step:** ONNX matches PyTorch on 36,000 drawings; TypeScript matches Python
  pixel for pixel; an end-to-end test runs real drawings through the whole browser pipeline.
- **Reproducible:** fixed seeds and splits, versioned model artifacts in W&B, and a training
  notebook that runs top to bottom (`ml/notebooks/doodle_lab_train.ipynb`).
- Full experiment log: [`docs/ml-notes.md`](docs/ml-notes.md)

## Tech stack

**ML:** Python, PyTorch, NumPy, Weights & Biases, ONNX, ONNX Runtime · **Frontend:** Next.js,
TypeScript, Tailwind CSS, ONNX Runtime Web, Planck.js (physics), Rough.js (hand-drawn look), Vitest ·
**Planned:** Web Audio (sounds), FastAPI + PostgreSQL (saved drawings, with consent), Vercel, GitHub Actions

## Project structure

```
frontend/
  src/ml/       in-browser model: renderer (matches Python), classifier, labels
  src/physics/  drawing to physics: splitting, shapes, part detection, vehicles,
                balls, balloons, parachutes, springs, cannons, helicopters, airplanes
  src/render/   the hand-drawn look (the player's strokes on their bodies)
  src/app/      pages: /play (the game) and / (model tester)
ml/
  src/          render.py (strokes to image), model.py (SketchCNN)
  scripts/      download, prepare data, train, export to ONNX, evaluate
  notebooks/    Colab training notebook
data/eval/      my own labeled test drawings
docs/           experiment log and images
```

## Run it locally

**Frontend** (Node.js 20+):

```bash
cd frontend
npm install        # also copies the ONNX Runtime engine into public/ort/
npm run dev        # http://localhost:3000/play
npm test           # 213 tests
```

**Train the model** (Python 3.12; training needs a GPU, e.g. Colab):

```bash
pip install -r ml/requirements-train.txt
python ml/scripts/download.py        # 12 categories x 30,000 drawings
python ml/scripts/prepare_data.py    # render + 80/10/10 split
python ml/scripts/train.py           # logs to Weights & Biases
python ml/scripts/export_onnx.py     # -> frontend/public/models/
```

## Roadmap

- [x] **Week 1: the model.** Data pipeline, CNN (97.2%), ONNX export, in-browser recognition,
      first check on real drawings (88.7%)
- [x] **Week 2: drawings come alive.** Physics, splitting drawings into objects and ramps, part
      detection, all 12 objects with "parts matter" behavior, the hand-drawn look
- [ ] **Week 3: 20 objects that impress.** Retrain with 8 more objects (flying saucer, train, boat, fish,
      butterfly, cloud, tree, star) and soccer balls as "ball"; airplanes that take off and land and
      helicopters that fly forward, controlled by tapping; sounds and effects
- [ ] **Week 4: testing with children.** A consent screen and anonymous drawing saving; test with 20 kids;
      measure the model on their drawings vs the dataset and improve it; simple games with goals

## Data and license

Sketch training data: Google Creative Lab's [Quick, Draw! dataset](https://github.com/googlecreativelab/quickdraw-dataset),
licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

© 2026 Christen Fernando. All rights reserved. This code is shared for viewing as a portfolio project.
