"""Weapon, contextual utensil, and fight detection for video and webcam frames."""

from __future__ import annotations

import os
import logging
import smtplib
import time
from collections import deque
from datetime import datetime
from email.message import EmailMessage
from pathlib import Path
from threading import Lock
from typing import Any

import cv2
import numpy as np
import onnxruntime as ort
import torch
from torchvision.models import resnet18
from ultralytics import YOLO

from app.config import GENERATED_DIR

ROOT = Path(__file__).resolve().parents[3]
MODEL_DIR = ROOT / "ml" / "models" / "threat"
SNAPSHOT_DIR = GENERATED_DIR / "threats"
SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
logger = logging.getLogger("sentinelai.email")

SAFE_CONTEXTS = {
    "knife": {
    "kitchen", "restaurant", "cafeteria", "dining_room", "food_court",
    "bakery", "butcher_shop", "pantry",
    },
    "scissors": {
        "kitchen", "restaurant", "cafeteria", "dining_room", "food_court",
        "bakery", "butcher_shop", "pantry",
    },
    "baseball_bat": {"baseball_field", "baseball_stadium", "sports_field", "sports_arena"},
    "hammer": {"workshop", "construction_site", "garage", "hardware_store"},
    "crowbar": {"workshop", "construction_site", "garage"},
    "metal_pipe": {"workshop", "construction_site", "garage"},
    "axe": {"woodworking_shop", "workshop", "forest", "camp_site"},
    "hatchet": {"woodworking_shop", "workshop", "forest", "camp_site"},
}
SAFE_SCENE_CONFIDENCE = 0.45
THREAT_CONFIDENCE = 0.18
# YOLO-World scores for small or partly occluded weapons can be lower than
# scores for large everyday objects. Temporal confirmation filters flicker.
OBJECT_PROMPT_CONFIDENCE = 0.25
SPECIALIST_WEAPON_CONFIDENCE = 0.20
SPECIALIST_CONFIRMED_CONFIDENCE = 0.55
SPECIALIST_MAX_BOX_AREA_RATIO = 0.50
UNCONFIRMED_WEAPON_CONFIDENCE = 0.55
# A knife or pair of scissors should be localized as an object, not as a large
# region of the scene. Broad boxes commonly occur when the detector mistakes
# fan blades, furniture edges, or other long shapes for a sharp object.
SHARP_OBJECT_MAX_BOX_AREA_RATIO = 0.12
SHARP_OBJECT_MAX_BOX_WIDTH_RATIO = 0.55
SHARP_OBJECT_MAX_BOX_HEIGHT_RATIO = 0.60
RANGE_CONTEXT_CONFIDENCE = 0.35
RANGE_EVIDENCE_CONFIDENCE = 0.10
ACTION_PROMPT_CONFIDENCE = 0.65
FIGHT_CONFIDENCE = 0.70
INCIDENT_COOLDOWN_SECONDS = 15.0
OBJECT_SCAN_INTERVAL = 0.5

FIREARM_PROMPTS = {
    "gun", "firearm", "handgun", "pistol", "revolver", "rifle",
    "assault rifle", "machine gun", "submachine gun", "automatic rifle",
    "shotgun", "person holding a firearm", "person holding a rifle",
    "person holding a handgun", "person pointing a firearm",
    "person holding a gun", "person pointing a gun",
}
ACTION_PROMPTS: set[str] = set()
ACTION_VERBS = {"fight", "attack", "punch", "kick", "stab", "hit", "threaten", "brandish", "strike", "assault"}
RANGE_CONTEXT_PROMPTS = {
    "shooting range", "firing range", "indoor shooting range",
    "outdoor shooting range", "target shooting range",
    "shooting range with paper targets", "person target shooting",
}
RANGE_EVIDENCE_PROMPTS = {
    "paper target at a shooting range", "shooting target",
    "tire backstop at a shooting range", "stacked tire shooting backstop",
}
PROMPT_LABELS = {
    **{label: "gun" for label in FIREARM_PROMPTS},
    "person holding a weapon": "weapon",
    "knife": "knife",
    "large knife": "knife",
    "combat knife": "knife",
    "box cutter": "knife",
    "utility knife": "knife",
    "razor blade": "knife",
    "scissors": "scissors",
    "pair of scissors": "scissors",
    "open scissors": "scissors",
    "office scissors": "scissors",
    "cutting scissors": "scissors",
    "scissor": "scissors",
    "sword": "sword",
    "machete": "machete",
    "axe": "axe",
    "hatchet": "hatchet",
    "spear": "spear",
    "crossbow": "crossbow",
    "baseball bat": "baseball_bat",
    "hammer": "hammer",
    "crowbar": "crowbar",
    "metal pipe": "metal_pipe",
    "metal bar": "metal_pipe",
    "bomb": "explosive",
    "grenade": "explosive",
    "molotov cocktail": "explosive",
    "explosive device": "explosive",
    "taser": "taser",
    **{label: "shooting_range_context" for label in RANGE_CONTEXT_PROMPTS},
    "paper target at a shooting range": "shooting_range_evidence",
    "shooting target": "shooting_range_evidence",
    "tire backstop at a shooting range": "shooting_range_evidence",
    "stacked tire shooting backstop": "shooting_range_evidence",
    **{label: "violent_action" for label in ACTION_PROMPTS},
}


class ThreatEngine:
    """Owns local models and applies the project's context-aware threat policy."""

    def __init__(self) -> None:
        world_path = MODEL_DIR / "yolov8s-worldv2.pt"
        specialist_path = MODEL_DIR / "gun_knife_yolo11n.pt"
        prompts_path = MODEL_DIR / "threat_prompts.txt"
        embeddings_path = MODEL_DIR / "threat_vocab_embeddings.npz"
        places_path = MODEL_DIR / "resnet18_places365.pth.tar"
        categories_path = MODEL_DIR / "categories_places365.txt"
        fight_path = MODEL_DIR / "fight_x3d_m.onnx"
        for path in (world_path, specialist_path, prompts_path, embeddings_path, places_path, categories_path, fight_path):
            if not path.is_file():
                raise FileNotFoundError(f"Required threat model is missing: {path}")

        self.prompt_labels = [line.strip() for line in prompts_path.read_text(encoding="utf-8").splitlines() if line.strip()]
        self.object_prompts = set(self.prompt_labels)
        self.world_model = YOLO(str(world_path))
        self.weapon_model = YOLO(str(specialist_path))
        prompt_embeddings = np.load(embeddings_path, allow_pickle=False)["embeddings"]
        if prompt_embeddings.ndim != 3 or prompt_embeddings.shape[1] != len(self.prompt_labels):
            raise ValueError(
                "Threat prompt embeddings do not match threat_prompts.txt; "
                "run ml/models/threat/build_vocabulary.py to regenerate them."
            )
        world_core = self.world_model.model
        world_core.txt_feats = torch.from_numpy(prompt_embeddings).to(
            device=next(world_core.parameters()).device,
            dtype=next(world_core.parameters()).dtype,
        )
        world_core.model[-1].nc = len(self.prompt_labels)
        world_core.names = self.prompt_labels
        self.world_model.model.names = self.prompt_labels
        self.device = "cpu"
        self.scene_model = resnet18(weights=None, num_classes=365)
        checkpoint = torch.load(places_path, map_location="cpu", weights_only=False)
        state = checkpoint.get("state_dict", checkpoint)
        state = {key.removeprefix("module."): value for key, value in state.items()}
        self.scene_model.load_state_dict(state, strict=True)
        self.scene_model.eval()
        self.scene_labels = []
        for line in categories_path.read_text(encoding="utf-8").splitlines():
            parts = line.split()
            if len(parts) >= 2:
                label = parts[0].removeprefix("/a/").removeprefix("/b/")
                self.scene_labels.append((int(parts[-1]), label))
        self.scene_labels.sort()
        self.fight_session = ort.InferenceSession(
            str(fight_path), providers=["CPUExecutionProvider"]
        )
        self.fight_input = self.fight_session.get_inputs()[0].name
        self.stream_states: dict[str, dict[str, Any]] = {}
        self.state_lock = Lock()
        self.last_incident: dict[str, list[dict[str, Any]]] = {}
        self.model_lock = Lock()

    def _state(self, source: str) -> dict[str, Any]:
        with self.state_lock:
            return self.stream_states.setdefault(source, {
                "fight_frames": deque(maxlen=32),
                "last_fight_inference": -1.0,
                "fight_scores": deque(maxlen=5),
                "last_scene_at": -100.0,
                "cached_scene": ("unknown", 0.0),
                "last_object_scan": -1.0,
                "object_history": deque(maxlen=3),
                "object_detections": [],
                "shooting_range_detected": False,
            })

    def reset_stream(self, source: str) -> None:
        """Clear per-run context so re-analysis cannot inherit old detections."""
        with self.state_lock:
            self.stream_states.pop(source, None)
        for key in [key for key in self.last_incident if key.startswith(f"{source}:")]:
            self.last_incident.pop(key, None)

    def scan_expected_range_in_video(self, video_path: str, source: str) -> bool:
        """Look across the clip for persistent range-specific backstop evidence."""
        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            return False
        fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
        stride = max(1, round(fps * OBJECT_SCAN_INTERVAL / 2))
        previous: list[dict[str, Any]] = []
        frame_index = 0
        found = False
        try:
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                if frame_index % stride == 0:
                    current = [
                        item for item in self._detections(frame)
                        if item["label"] == "shooting_range_evidence"
                    ]
                    if any(
                        old["model_prompt"] == item["model_prompt"]
                        and self._box_iou(old["bbox"], item["bbox"]) >= 0.20
                        for item in current
                        for old in previous
                    ):
                        found = True
                        break
                    previous = current
                frame_index += 1
        finally:
            cap.release()
        self._state(source)["shooting_range_detected"] = found
        return found

    def classify_scene(self, frame: np.ndarray) -> tuple[str, float]:
        """Return the top Places365 scene label and score for one frame."""
        height, width = frame.shape[:2]
        scale = 256 / min(height, width)
        resized = cv2.resize(frame, (max(224, round(width * scale)), max(224, round(height * scale))))
        h, w = resized.shape[:2]
        crop = resized[(h - 224) // 2:(h + 224) // 2, (w - 224) // 2:(w + 224) // 2]
        rgb = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        tensor = (rgb - np.array([0.485, 0.456, 0.406], np.float32)) / np.array([0.229, 0.224, 0.225], np.float32)
        with torch.inference_mode():
            logits = self.scene_model(torch.from_numpy(tensor.transpose(2, 0, 1)).unsqueeze(0))
            probs = torch.softmax(logits, dim=1)[0]
            confidence, idx = probs.max(dim=0)
        label = self.scene_labels[int(idx)][1].replace("_", " ") if int(idx) < len(self.scene_labels) else "unknown"
        return label, float(confidence)

    def _scene(self, frame: np.ndarray, timestamp: float, source: str) -> tuple[str, float]:
        state = self._state(source)
        if timestamp - state["last_scene_at"] < 2.0:
            return state["cached_scene"]
        label, confidence = self.classify_scene(frame)
        state["cached_scene"] = (label, float(confidence))
        state["last_scene_at"] = timestamp
        return state["cached_scene"]

    @staticmethod
    def _prepare_fight_frame(frame: np.ndarray) -> np.ndarray:
        h, w = frame.shape[:2]
        scale = 256 / min(h, w)
        resized = cv2.resize(frame, (max(224, round(w * scale)), max(224, round(h * scale))))
        h, w = resized.shape[:2]
        return resized[(h - 224) // 2:(h + 224) // 2, (w - 224) // 2:(w + 224) // 2]

    def _fight(self, frame: np.ndarray, timestamp: float, source: str) -> float | None:
        state = self._state(source)
        frames = state["fight_frames"]
        if not frames or timestamp - frames[-1][0] >= 0.12:
            frames.append((timestamp, self._prepare_fight_frame(frame)))
        if timestamp - state["last_fight_inference"] < 0.5 or len(frames) < 2:
            return None
        start, end = timestamp - 2.0, timestamp
        samples = list(frames)
        if samples[0][0] > start + 0.15:
            return None
        wanted = np.linspace(start, end, 16)
        times = np.array([item[0] for item in samples])
        indices = np.clip(np.searchsorted(times, wanted), 0, len(samples) - 1)
        clip = np.stack([samples[int(i)][1] for i in indices])
        clip = clip[..., ::-1].copy()
        tensor = (clip.astype(np.float32) / 255.0 - 0.45) / 0.225
        tensor = np.transpose(tensor, (3, 0, 1, 2))[None].astype(np.float32)
        inputs = self.fight_session.get_inputs()[0].shape
        if len(inputs) == 5 and inputs[1] == 16:
            tensor = np.transpose(tensor, (0, 2, 1, 3, 4))
        logits = self.fight_session.run(None, {self.fight_input: tensor})[0].reshape(-1)
        exp = np.exp(logits - logits.max())
        score = float(exp[1] / exp.sum()) if len(exp) > 1 else 0.0
        state["fight_scores"].append(score)
        state["last_fight_inference"] = timestamp
        recent_scores = list(state["fight_scores"])[-5:]
        if score < FIGHT_CONFIDENCE:
            return None
        return score if sum(value >= FIGHT_CONFIDENCE for value in recent_scores) >= 3 else None

    def _detections(self, frame: np.ndarray) -> list[dict[str, Any]]:
        found: list[dict[str, Any]] = []
        with self.model_lock:
            world_result = self.world_model.predict(
                frame,
                conf=min(THREAT_CONFIDENCE, RANGE_EVIDENCE_CONFIDENCE),
                imgsz=512,
                device="cpu",
                verbose=False,
            )[0]
            specialist_result = self.weapon_model.predict(
                frame,
                conf=SPECIALIST_WEAPON_CONFIDENCE,
                imgsz=640,
                device="cpu",
                verbose=False,
            )[0]

        if world_result.boxes is not None:
            names = world_result.names
            for box in world_result.boxes:
                prompt = str(names[int(box.cls.item())]).lower().strip()
                confidence = float(box.conf.item())
                if prompt not in self.object_prompts:
                    continue
                prompt_action = prompt in ACTION_PROMPTS or (
                    prompt.startswith("person ")
                    and any(verb in prompt.split() for verb in ACTION_VERBS)
                )
                if prompt_action and confidence < ACTION_PROMPT_CONFIDENCE:
                    continue
                minimum_confidence = (
                    RANGE_EVIDENCE_CONFIDENCE
                    if prompt in RANGE_EVIDENCE_PROMPTS
                    else RANGE_CONTEXT_CONFIDENCE
                    if prompt in RANGE_CONTEXT_PROMPTS
                    else OBJECT_PROMPT_CONFIDENCE
                )
                if confidence < minimum_confidence:
                    continue
                label = PROMPT_LABELS.get(prompt)
                if label is None:
                    label = "violent_action" if prompt_action else prompt.replace(" ", "_")
                candidate = {
                    "label": label,
                    "model_prompt": prompt,
                    "target_type": "person" if prompt.startswith("person ") else "object",
                    "confidence": confidence,
                    "bbox": [float(v) for v in box.xyxy[0].tolist()],
                    "prompt_action": prompt_action,
                    "detector": "open_vocabulary",
                }
                overlapping = next((
                    previous for previous in found
                    if previous["label"] == label
                    and self._box_iou(previous["bbox"], candidate["bbox"]) >= 0.50
                ), None)
                if overlapping is None:
                    found.append(candidate)
                elif confidence > overlapping["confidence"]:
                    found[found.index(overlapping)] = candidate

        # Use the Hugging Face YOLO11 threat checkpoint to confirm the two
        # visually similar, high-risk classes. It predicts object boxes only,
        # so a broad person/phone match cannot become a gun label here.
        if specialist_result.boxes is not None:
            for box in specialist_result.boxes:
                label = str(
                    specialist_result.names[int(box.cls.item())]
                ).lower().strip()
                if label not in {"gun", "knife"}:
                    continue
                confidence = float(box.conf.item())
                bbox = [float(v) for v in box.xyxy[0].tolist()]
                box_area = max(0.0, bbox[2] - bbox[0]) * max(0.0, bbox[3] - bbox[1])
                frame_area = max(1.0, float(frame.shape[0] * frame.shape[1]))
                # A box covering most of a frame is a known failure mode on
                # dark, low-contrast footage. It is not a usable weapon
                # localization and must never become a threat alert.
                if box_area / frame_area > SPECIALIST_MAX_BOX_AREA_RATIO:
                    continue
                same_class_world_match = any(
                    item.get("detector") == "open_vocabulary"
                    and item.get("target_type") == "object"
                    and item["label"] == label
                    and item["confidence"] >= OBJECT_PROMPT_CONFIDENCE
                    and self._box_iou(item["bbox"], bbox) >= 0.15
                    for item in found
                )
                if confidence < SPECIALIST_CONFIRMED_CONFIDENCE and not same_class_world_match:
                    # Retain a localized weak match for operator review, but
                    # intentionally omit its guessed class. This avoids
                    # presenting a knife as a confirmed gun (or vice versa).
                    found.append({
                        "label": "weapon",
                        "candidate_label": label,
                        "model_prompt": f"unconfirmed specialist {label} match",
                        "target_type": "object",
                        "confidence": confidence,
                        "bbox": bbox,
                        "prompt_action": False,
                        "detector": "specialist_review",
                        "review_only": True,
                        "display_label": "Possible weapon — review",
                    })
                    continue
                candidate = {
                    "label": label,
                    "model_prompt": f"Hugging Face specialist {label} detector",
                    "target_type": "object",
                    "confidence": confidence,
                    "bbox": bbox,
                    "prompt_action": False,
                    "detector": "specialist",
                }
                overlapping = next((
                    previous for previous in found
                    if previous["label"] == label
                    and self._box_iou(previous["bbox"], candidate["bbox"]) >= 0.35
                ), None)
                if overlapping is None:
                    found.append(candidate)
                elif confidence > overlapping["confidence"]:
                    found[found.index(overlapping)] = candidate

        # Combine independent, spatially consistent evidence: a localized
        # specialist weapon box plus an open-vocabulary prompt describing a
        # person holding that same class. Person-level language matches by
        # themselves remain review-only; this promotion requires a small
        # object box at useful confidence and the object center inside the
        # matching person's box.
        promoted_person_matches: set[int] = set()
        for item in found:
            if not item.get("review_only") or item.get("detector") != "specialist_review":
                continue
            candidate_label = item.get("candidate_label")
            if candidate_label not in {"gun", "knife"} or item["confidence"] < 0.50:
                continue
            x1, y1, x2, y2 = item["bbox"]
            center_x, center_y = (x1 + x2) / 2, (y1 + y2) / 2
            matching_person = next((
                person for person in found
                if person.get("detector") == "open_vocabulary"
                and person.get("target_type") == "person"
                and PROMPT_LABELS.get(person.get("model_prompt", "")) == candidate_label
                and person["confidence"] >= 0.35
                and person["bbox"][0] <= center_x <= person["bbox"][2]
                and person["bbox"][1] <= center_y <= person["bbox"][3]
            ), None)
            if matching_person:
                item.update(
                    label=candidate_label,
                    model_prompt=f"localized {candidate_label} match corroborated by person-held prompt",
                    detector="model_consensus",
                    review_only=False,
                    display_label=candidate_label.title(),
                )
                promoted_person_matches.add(id(matching_person))
        if promoted_person_matches:
            found = [item for item in found if id(item) not in promoted_person_matches]

        # Do not turn a weak open-vocabulary guess into a confirmed gun/knife.
        # The specialist can confirm a lower-scoring match; otherwise the
        # generic model must be confident on the object itself.
        found = [
            item for item in found
            if not (
                item.get("detector") == "open_vocabulary"
                and item["target_type"] == "object"
                and item["label"] in {"gun", "knife"}
                and item["confidence"] < UNCONFIRMED_WEAPON_CONFIDENCE
                and not any(
                    other.get("detector") == "specialist"
                    and other["label"] == item["label"]
                    and self._box_iou(other["bbox"], item["bbox"]) >= 0.15
                    for other in found
                )
            )
        ]
        # Knife and scissors prompts can describe the same sharp object box.
        # Keep the higher-confidence class instead of reporting both labels.
        sharp_item_matches = [
            item for item in found if item["label"] in {"knife", "scissors"}
        ]
        suppressed_sharp_matches: set[int] = set()
        for index, item in enumerate(sharp_item_matches):
            for other in sharp_item_matches[index + 1:]:
                if item["label"] == other["label"] or self._box_iou(item["bbox"], other["bbox"]) < 0.50:
                    continue
                loser = item if item["confidence"] < other["confidence"] else other
                suppressed_sharp_matches.add(id(loser))
        found = [item for item in found if id(item) not in suppressed_sharp_matches]

        # Do not turn a broad scene/fixture match into a sharp-object alert.
        # Ceiling fans are a known ambiguous visual pattern: their long blades
        # can be labeled as knives or scissors, often with an implausibly large
        # box. Keep such matches visible for an operator, but prevent them from
        # being overlaid as confirmed threats or triggering an email.
        frame_height, frame_width = frame.shape[:2]
        frame_area = max(1.0, float(frame_width * frame_height))
        for item in found:
            if item["label"] not in {"knife", "scissors"}:
                continue
            x1, y1, x2, y2 = item["bbox"]
            box_width = max(0.0, x2 - x1)
            box_height = max(0.0, y2 - y1)
            box_area_ratio = (box_width * box_height) / frame_area
            if (
                box_area_ratio > SHARP_OBJECT_MAX_BOX_AREA_RATIO
                or box_width / max(1.0, frame_width) > SHARP_OBJECT_MAX_BOX_WIDTH_RATIO
                or box_height / max(1.0, frame_height) > SHARP_OBJECT_MAX_BOX_HEIGHT_RATIO
            ):
                item.update(
                    label="possible_sharp_object",
                    review_only=True,
                    display_label="Possible sharp object — review",
                    review_reason=(
                        "The model match covers an unusually large part of the image; "
                        "it may be a fixed object or scene feature."
                    ),
                )

        # A generic "weapon in hand" prompt can overlap a more specific item.
        # Keep the specific class when both models prompts identify the same region.
        return [
            item for item in found
            if item["label"] != "weapon"
            or not any(
                other["label"] != "weapon"
                and self._box_iou(item["bbox"], other["bbox"]) >= 0.30
                for other in found
            )
        ]

    @staticmethod
    def _box_iou(a: list[float], b: list[float]) -> float:
        x1, y1 = max(a[0], b[0]), max(a[1], b[1])
        x2, y2 = min(a[2], b[2]), min(a[3], b[3])
        intersection = max(0.0, x2 - x1) * max(0.0, y2 - y1)
        area_a = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
        area_b = max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])
        return intersection / max(area_a + area_b - intersection, 1e-6)

    def process_frame(
        self,
        frame: np.ndarray,
        timestamp: float,
        source: str,
        *,
        include_non_threats: bool = False,
    ) -> list[dict[str, Any]]:
        state = self._state(source)
        if timestamp - state["last_object_scan"] >= OBJECT_SCAN_INTERVAL:
            detections = self._detections(frame)
            state["last_object_scan"] = timestamp
            state["object_history"].append(detections)
            stable = []
            for item in detections:
                support = 1
                for previous_frame in list(state["object_history"])[:-1]:
                    if any(
                        previous["label"] == item["label"]
                        and self._box_iou(previous["bbox"], item["bbox"]) >= 0.20
                        for previous in previous_frame
                    ):
                        support += 1
                # Keep a strong one-frame match (short clips and briefly
                # visible objects otherwise disappear); require temporal
                # support for lower-confidence detections.
                corroborated_weapon = (
                    item.get("detector") == "model_consensus"
                    and item["confidence"] >= 0.50
                )
                if support >= 2 or item["confidence"] >= 0.62 or corroborated_weapon:
                    stable.append(item)
            state["object_detections"] = stable
        detections = state["object_detections"]
        range_scene = any(
            item["label"] == "shooting_range_context"
            and item["confidence"] >= RANGE_CONTEXT_CONFIDENCE
            for item in detections
        )
        range_evidence = any(
            item["label"] == "shooting_range_evidence"
            and item["confidence"] >= RANGE_EVIDENCE_CONFIDENCE
            for item in detections
        )
        verified_shooting_range = state["shooting_range_detected"] or (range_scene and range_evidence)
        context_labels = {
            "knife", "scissors", "baseball_bat", "hammer", "crowbar",
            "metal_pipe", "axe", "hatchet", "shooting_range_context",
            "shooting_range_evidence",
        }
        context_candidates = [item for item in detections if item["label"] in context_labels]
        scene = self._scene(frame, timestamp, source) if context_candidates else state["cached_scene"]
        events = []
        classified = []
        for item in detections:
            if item["label"] in {"shooting_range_context", "shooting_range_evidence"}:
                continue
            if item.get("review_only"):
                item.update(
                    is_threat=False,
                    severity="REVIEW",
                    context=scene[0],
                    message=item.get(
                        "review_reason",
                        "A possible weapon match needs operator confirmation before it is treated as a threat.",
                    ),
                )
                classified.append(item)
                continue
            # A person-level language match is not enough to establish that
            # the person is holding a gun: phones and other handheld objects
            # often produce the same match. Keep it visible for operator
            # review, but do not create a threat event or send an email unless
            # the model also localizes a weapon object directly.
            if item.get("target_type") == "person" and not item.get("prompt_action"):
                item.update(
                    is_threat=False,
                    severity="REVIEW",
                    display_label="Possible weapon match",
                    context=scene[0],
                    message="Possible weapon-related person match; no weapon object was independently localized.",
                )
                classified.append(item)
                continue
            safe_range = item["label"] == "gun" and verified_shooting_range
            safe_context = safe_range or (
                scene[0].replace(" ", "_") in SAFE_CONTEXTS.get(item["label"], set())
                and scene[1] >= SAFE_SCENE_CONFIDENCE
            )
            if safe_context:
                context_name = "shooting range" if safe_range else scene[0]
                item.update(is_threat=False, severity="SAFE", context=context_name, message=f"{item['label']} in a recognized expected-use scene.")
            else:
                reason = f"open-vocabulary match '{item['model_prompt']}'"
                item.update(is_threat=True, severity="HIGH", context=scene[0], message=reason)
                events.append(item)
            classified.append(item)

        fight_score = self._fight(frame, timestamp, source)
        if fight_score is not None:
            fight = {"label": "fight", "model_prompt": "possible physical confrontation", "target_type": "action", "confidence": fight_score, "bbox": [0, 0, frame.shape[1], frame.shape[0]], "is_threat": True, "severity": "HIGH", "context": scene[0], "message": "A possible physical confrontation was detected."}
            events.append(fight)
            classified.append(fight)
        # Recorded-video callers need only threat events for event persistence
        # and red overlays. The live monitor also displays expected-use matches.
        return classified if include_non_threats else events

    def record_incident(self, frame: np.ndarray, event: dict[str, Any], timestamp: float, source: str) -> dict[str, Any] | None:
        key = f"{source}:{event['label']}"
        # Uploaded clips must use their media clock. Processing wall time can
        # be much slower than playback on CPU and otherwise creates duplicate
        # alerts for the same event simply because inference took a long time.
        now = timestamp if source.startswith("video-") else time.monotonic()
        bbox = event["bbox"]
        previous_incidents = self.last_incident.setdefault(key, [])
        previous_incidents[:] = [
            incident for incident in previous_incidents
            if now - incident["time"] < INCIDENT_COOLDOWN_SECONDS
        ]
        if any(
            self._box_iou(incident["bbox"], bbox) >= 0.20
            for incident in previous_incidents
        ):
            return None
        marked = frame.copy()
        x1, y1, x2, y2 = [int(v) for v in event["bbox"]]
        cv2.rectangle(marked, (x1, y1), (x2, y2), (0, 0, 255), 3)
        text = "POTENTIAL SAFETY CONCERN"
        cv2.putText(marked, text, (x1, max(20, y1 - 8)), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 255), 2)
        stamp = datetime.now()
        filename = f"threat_{stamp:%Y%m%d_%H%M%S_%f}_{event['label']}.jpg"
        snapshot_path = SNAPSHOT_DIR / filename
        if not cv2.imwrite(str(snapshot_path), marked):
            logger.error("Could not write threat evidence image to %s.", snapshot_path)
            return None
        previous_incidents.append({"time": now, "bbox": list(bbox)})
        mail_result = send_alert_email(snapshot_path, event, source, timestamp)
        return {"filename": filename, "snapshot_url": f"/generated/threats/{filename}", "created_at": stamp.isoformat(), "email": mail_result}


def send_alert_email(snapshot: Path, event: dict[str, Any], source: str, timestamp: float) -> dict[str, Any]:
    recipient = os.getenv("ALERT_EMAIL_TO", "").strip()
    host = os.getenv("SMTP_HOST", "").strip()
    if not recipient or not host:
        return {"sent": False, "reason": "Set ALERT_EMAIL_TO and SMTP_HOST to enable email alerts."}
    message = EmailMessage()
    message["Subject"] = "Please review a potential safety concern"
    message["From"] = os.getenv("SMTP_FROM", os.getenv("SMTP_USER", "sentinelai@localhost"))
    message["To"] = recipient
    message.set_content(_alert_email_body(event, source, timestamp))
    attachment_name = "live-camera-evidence.jpg" if source == "live-webcam" else "video-evidence.jpg"
    message.add_attachment(snapshot.read_bytes(), maintype="image", subtype="jpeg", filename=attachment_name)
    try:
        _deliver_email(message)
        return {"sent": True}
    except Exception as exc:
        # Do not expose SMTP server internals or credentials in API responses.
        logger.exception("Threat alert email delivery failed (%s).", type(exc).__name__)
        return {"sent": False, "reason": _email_failure_reason(exc)}


def _alert_email_body(event: dict[str, Any], source: str, timestamp: float) -> str:
    label = _plain_detection_name(str(event.get("label", "activity")))
    if source == "live-webcam":
        observed = event.get("observed_at") or datetime.now().astimezone().strftime(
            "%A, %B %d, %Y at %I:%M %p %Z"
        )
        where_when = f"The live camera observed it on {observed}."
    else:
        observed = f"about {timestamp:.1f} seconds into the uploaded video"
        where_when = f"It appears {observed}."
    confidence = float(event.get("confidence", 0))
    return (
        "Hello,\n\n"
        "The SentinelAI camera system noticed something that may need your attention. "
        f"It may have detected {label} (estimated confidence {confidence:.0%}). {where_when}\n\n"
        "I’ve attached a still image from the footage. Please review it and the original "
        "camera footage to decide whether any follow-up is needed. Automated detection can "
        "be mistaken, so please verify the situation before taking action.\n\n"
        "Regards,\nSentinelAI Monitoring\n"
    )


def _plain_detection_name(label: str) -> str:
    descriptions = {
        "gun": "a firearm",
        "weapon": "a possible weapon",
        "knife": "a knife",
        "scissors": "scissors",
        "sword": "a sword",
        "machete": "a machete",
        "axe": "an axe",
        "hatchet": "a hatchet",
        "baseball_bat": "a baseball bat",
        "hammer": "a hammer",
        "crowbar": "a crowbar",
        "metal_pipe": "a metal pipe",
        "explosive": "a possible explosive object",
        "violent_action": "violent activity",
        "fight": "a physical confrontation",
    }
    return descriptions.get(label.lower(), "a possible " + label.replace("_", " "))


def _deliver_email(message: EmailMessage) -> None:
    host = os.getenv("SMTP_HOST", "").strip()
    port = int(os.getenv("SMTP_PORT", "587"))
    security = os.getenv("SMTP_SECURITY", "starttls").strip().lower()
    user = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "").strip()
    # Google displays App Passwords in four groups; copied spaces are visual
    # separators and must not be included in SMTP AUTH.
    if host.lower() in {"smtp.gmail.com", "smtp.googlemail.com"}:
        password = "".join(password.split())
        if user and len(password) != 16:
            raise ValueError(
                "Gmail SMTP_PASSWORD must be the 16-character Google App Password. "
                "Remove spaces and do not use your normal Google password."
            )
    if security not in {"starttls", "ssl", "none"}:
        raise ValueError("SMTP_SECURITY must be starttls, ssl, or none")
    if security == "ssl":
        connection = smtplib.SMTP_SSL(host, port, timeout=20)
    else:
        connection = smtplib.SMTP(host, port, timeout=20)
    with connection as server:
        server.ehlo()
        if security == "starttls":
            server.starttls()
            server.ehlo()
        if user:
            if not password:
                raise ValueError("SMTP_PASSWORD is required when SMTP_USER is set")
            server.login(user, password)
        server.send_message(message)


def send_test_email(recipient: str | None = None) -> dict[str, Any]:
    host = os.getenv("SMTP_HOST", "").strip()
    target = (recipient or os.getenv("ALERT_EMAIL_TO", "")).strip()
    user = os.getenv("SMTP_USER", "").strip()
    if not host or not target:
        return {"sent": False, "reason": "Set SMTP_HOST and ALERT_EMAIL_TO in the root .env file first."}
    message = EmailMessage()
    message["Subject"] = "A quick email check from SentinelAI"
    message["From"] = os.getenv("SMTP_FROM", user or "sentinelai@localhost")
    message["To"] = target
    message.set_content(
        "Hello,\n\n"
        "This is a quick check to confirm SentinelAI can reach this inbox. If a potential "
        "safety concern is later detected, the system will send a message with an image for review.\n\n"
        "Regards,\nSentinelAI Monitoring\n"
    )
    try:
        _deliver_email(message)
        return {"sent": True, "recipient": target}
    except Exception as exc:
        logger.exception("Test email delivery failed (%s).", type(exc).__name__)
        return {"sent": False, "reason": _email_failure_reason(exc)}


def _email_failure_reason(exc: Exception) -> str:
    if isinstance(exc, smtplib.SMTPServerDisconnected):
        return (
            "The SMTP server closed the connection during authentication. For Gmail, verify "
            "SMTP_USER is the full sending address and SMTP_PASSWORD is a current 16-character "
            "Google App Password (not your account password); spaces are removed automatically. "
            "If it still fails, check Google account security and whether your network/VPN blocks SMTP."
        )
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return (
            "SMTP authentication was rejected. Verify SMTP_USER and the provider-specific "
            "SMTP password/app password, then restart the backend."
        )
    if isinstance(exc, ValueError):
        return str(exc)
    return f"Email delivery failed ({type(exc).__name__}). Check SMTP host, port, security mode, and backend logs."


_engine: ThreatEngine | None = None
_engine_lock = Lock()


def get_threat_engine() -> ThreatEngine:
    global _engine
    with _engine_lock:
        if _engine is None:
            _engine = ThreatEngine()
        return _engine
