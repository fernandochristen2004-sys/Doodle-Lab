# Doodle Lab

**A hand-drawn physics game for kids: draw a car, a balloon or a cannon, and it comes to life.**
An AI model trained from scratch recognizes what you drew, right in your browser.

![A car with big wheels races a car with small wheels: the big wheels win](docs/images/big_vs_small_wheels.gif)

> 🚧 **Work in progress (week 1 of 4).** The sketch recognizer runs in the browser today.
> Physics, levels and challenge links are next. See the [roadmap](#roadmap).

---

## What works today
![Drawing a car and the model recognizing it](docs/images/demo_predict.gif)
- **Draw** with a mouse, finger or stylus, and the drawing is recognized live after every stroke
- **12 objects:** car, truck, bicycle, skateboard, airplane, helicopter, hot air balloon,
  parachute, cannon, plus a ball (circle), spring (zigzag) and ramp (line)
- **Kid-friendly answers:** *"I think it's a car! 🚗"*, or, when the model isn't sure,
  *"Hmm… is it a hot air balloon or a parachute?"*
- **Runs entirely in the browser:** no server and no account, and drawings aren't sent
  anywhere to be recognized

## Key numbers

| | |
|---|---|
| Test accuracy (Quick, Draw!, 36,000 drawings) | **97.2% top-1 · 99.7% top-3** |
| Accuracy on my own 62 drawings | **88.7% top-1 · 96.8% top-3** ([details](#real-drawings-vs-the-dataset-first-check)) |
| Inference in the browser | **~2.5 ms** per drawing (median of 200 runs, laptop) |
| Model size | **1.16 MB** (288k parameters, trained from scratch) |
| Browser vs Python | identical predictions; renderer pixel-identical (**56 automated tests**) |

## How it works

```mermaid
flowchart LR
    subgraph Training ["Training (Python, Colab GPU)"]
        A[Quick, Draw! strokes<br/>12 x 30,000] --> B[render.py<br/>strokes to 28x28]
        B --> C[SketchCNN<br/>PyTorch, W&B tracked]
        C --> D[export to ONNX<br/>+ parity checks]
    end
    subgraph Browser ["In the browser (TypeScript)"]
        E[Player draws<br/>on canvas] --> F[render.ts<br/>same algorithm]
        F --> G[ONNX Runtime Web<br/>~2.5 ms]
        G --> H[I think it's a car!]
    end
    D -- sketch_cnn.onnx --> G
```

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
weakness, and real players will make it too. Fix planned: add Quick, Draw!'s *soccer ball* and
*basketball* categories as "ball". The other 3 mistakes (truck to car, skateboard to cannon) are the
same look-alikes the confusion matrix predicted. The browser and Python agreed on all 62
predictions. Measuring this gap on real players' drawings is the focus of week 4.

## Engineering highlights

- **Found and fixed a train/production mismatch before it shipped:** the original renderer (PIL)
  couldn't be reproduced in a browser, and about 15% of pixels differed. I replaced it with a
  portable algorithm, retrained (no accuracy lost: 97.24% to 97.22%), and added exact parity tests.
- **Verified at every step:** ONNX matches PyTorch on 36,000 drawings; TypeScript matches Python
  pixel for pixel; an end-to-end test runs real drawings through the whole browser pipeline and
  compares probabilities to Python's.
- **Reproducible:** fixed seeds and splits, versioned model artifacts in W&B, and a training
  notebook that runs top to bottom (`ml/notebooks/doodle_lab_train.ipynb`).
- Full experiment log: [`docs/ml-notes.md`](docs/ml-notes.md)

## Tech stack

**ML:** Python, PyTorch, NumPy, Weights & Biases, ONNX, ONNX Runtime · **Frontend:** Next.js,
TypeScript, Tailwind CSS, ONNX Runtime Web, Vitest · **Backend (coming):** FastAPI, PostgreSQL ·
**Planned:** Matter.js (physics), Rough.js (hand-drawn look), Vercel, GitHub Actions

## Project structure

```
frontend/   Next.js app: drawing canvas, in-browser model, tests
backend/    FastAPI service (challenge links, saved drawings: coming)
ml/
  src/        render.py (strokes to image), model.py (SketchCNN)
  scripts/    download, prepare data, train, export to ONNX, evaluate
  notebooks/  Colab training notebook
docs/       experiment log and images
```

## Run it locally

**Frontend** (Node.js 20+):

```bash
cd frontend
npm install        # also copies the ONNX Runtime engine into public/ort/
npm run dev        # http://localhost:3000
npm test           # 56 tests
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
- [ ] **Week 2: drawings come alive.** Strokes become physics bodies; wheel and wing detection
      (bigger wheels drive faster, bigger wings glide further)
- [ ] **Week 3: the game.** Puzzle levels with ink limits and stars, backend, deployment, playtesting
- [ ] **Week 4: ML depth.** Measure accuracy on real players' drawings vs the dataset, improve it
      with stroke augmentation, challenge links with recorded race replays

## Data and license

Sketch training data: Google Creative Lab's [Quick, Draw! dataset](https://github.com/googlecreativelab/quickdraw-dataset),
licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

© 2026 Christen Fernando. All rights reserved. This code is shared for viewing as a portfolio project.
