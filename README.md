# Doodle Lab ✏️

Draw anything and watch it come to life!

A hand-drawn physics game where AI recognizes what you draw (cars, balloons, planes) and finds their parts, like wheels and wings. Then physics brings your drawing to life, and *how* you drew it changes how it moves.

**Status:** In progress

## How it works
1. You draw on the canvas
2. A sketch-recognition model (trained on Google's Quick, Draw! dataset) figures out what you drew
3. Part detection finds functional parts, like wheels and wings
4. A physics engine brings it to life: big wheels go fast, bigger wings glide further

## Tech stack
PyTorch · ONNX Runtime Web · Next.js · TypeScript · Matter.js · FastAPI · PostgreSQL

## Structure
- `frontend/`: Next.js game (canvas, physics, in-browser model)
- `backend/`: FastAPI (challenge links, saved drawings)
- `ml/`: sketch recognition training

## Privacy
No accounts and no personal data. Drawings are only saved anonymously when you create a challenge link.

## Data
Sketch training data from Google Creative Lab's [Quick, Draw! dataset](https://github.com/googlecreativelab/quickdraw-dataset), licensed under CC BY 4.0.
