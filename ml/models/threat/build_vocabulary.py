"""Compile threat_prompts.txt into offline YOLO-World text embeddings.

Run after changing the prompt list. This one-time build needs Ultralytics' text
encoder; the backend uses the saved NPZ and does not load the text encoder.
"""

from pathlib import Path

import numpy as np
from ultralytics import YOLO


MODEL_DIR = Path(__file__).resolve().parent
prompts = [
    line.strip()
    for line in (MODEL_DIR / "threat_prompts.txt").read_text(encoding="utf-8").splitlines()
    if line.strip()
]

model = YOLO(str(MODEL_DIR / "yolov8s-worldv2.pt"))
model.set_classes(prompts)
embeddings = model.model.txt_feats.detach().cpu().numpy()
np.savez_compressed(MODEL_DIR / "threat_vocab_embeddings.npz", embeddings=embeddings)
print(f"Saved {len(prompts)} prompt embeddings to {MODEL_DIR / 'threat_vocab_embeddings.npz'}")
