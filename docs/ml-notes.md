# ML experiment log

## Run 1: baseline-28px

Notebook: `ml/notebooks/doodle_lab_train.ipynb` (W&B run `baseline-28px-v2`)

- Data: Quick, Draw! simplified strokes, 12 categories x 30,000 drawings, 80/10/10 split
- Model: SketchCNN, 3 conv blocks, 288,428 params, 1.17 MB checkpoint
- Training: 15 epochs, AdamW + OneCycle (max lr 3e-3), batch 512, T4 GPU, ~30 s/epoch
- **Test: 97.2% top-1, 99.7% top-3** (97.24% / 99.69%, best epoch 15)
- Reproducibility: an earlier identical run (`baseline-28px`) got 97.23% / 99.70%, so the result is stable.

Per-class (worst): truck 92.6%, car 94.3%, cannon 96.0%, skateboard 96.6%
Best: circle 99.0%, line 99.0%, airplane 99.0%, bicycle 98.7%

Top confusions (of 3,000 test drawings each):
- truck -> car 168, car -> truck 147 (about a third of all errors)
- hot air balloon -> parachute 70, parachute -> hot air balloon 56
- skateboard -> cannon 52

Notes:
- Train acc reached 99.3% while val loss plateaued from epoch ~9: mild overfitting. Candidate fix: stroke augmentation (Week 4).
- Car/truck confusion is low-cost in the game (both are wheeled vehicles). Merged, accuracy would be ~98.1%.
- Balloon/parachute confusion is high-cost (opposite behaviors). Idea: when top-1 confidence is low, let the player pick from the top-2.
- These numbers are on Quick, Draw! data. Real player drawings will be measured separately in Week 4.

Next experiments: 64px input, wider model (--width 48), stroke augmentation.

## Export to ONNX

- Exported `best.pt` (epoch 15) to `frontend/public/models/sketch_cnn.onnx`: 1.16 MB, opset 17, dynamic batch size
- ONNX vs PyTorch on all 36,000 test drawings: identical predictions (100.00%), max logit difference 1.7e-05
- ONNX test accuracy: 97.24% top-1, 99.69% top-3 (same as PyTorch)
- Python CPU inference (onnxruntime): 0.33 ms median per drawing. Browser timing comes on Day 6.
- 24 parity samples (2 per class, 24/24 correct) saved for testing the TypeScript renderer