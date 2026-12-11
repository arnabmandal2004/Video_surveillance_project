"""Context-aware live webcam analysis using the shared local threat engine."""

from __future__ import annotations

import time
from datetime import datetime
from typing import Any

import cv2
import numpy as np

from app.services.threat_detection_service import get_threat_engine
from ml.detection.webcam_detector import get_webcam_detector


def analyze_live_frame(image_bytes: bytes) -> dict[str, Any]:
    frame = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("Unable to decode webcam frame.")

    now = time.monotonic()
    source = "live-webcam"
    engine = get_threat_engine()
    # Show everyday COCO classes continuously; the open-vocabulary threat
    # engine separately checks for weapons and violent activity.
    common_objects = get_webcam_detector().detect_frame(frame)["detections"]
    # COCO's airplane class can fire on ceiling fixtures in upward-facing
    # laptop-camera views. A box covering virtually the entire frame is not a
    # useful localized object detection; omit that specific implausible result.
    frame_area = max(1.0, float(frame.shape[0] * frame.shape[1]))
    common_objects = [
        item for item in common_objects
        if not (
            item["class_name"] == "airplane"
            and max(0.0, item["bbox"][2] - item["bbox"][0])
            * max(0.0, item["bbox"][3] - item["bbox"][1])
            / frame_area > 0.85
        )
    ]
    detections = engine.process_frame(
        frame, now, source, include_non_threats=True
    )
    final_detections = [{
        "class_id": item["class_id"],
        "class_name": item["class_name"],
        "display_name": item["class_name"].replace("_", " ").title(),
        "confidence": item["confidence"],
        "bbox": item["bbox"],
        "is_threat": False,
        "threat_level": "NONE",
        "message": "Common object detected; this class has not been assessed by the threat detector.",
    } for item in common_objects]
    alerts = []

    for item in detections:
        if item["label"] in {"shooting_range_context", "shooting_range_evidence"}:
            continue
        final_detections.append({
            "class_id": -1,
            "class_name": item["label"],
            "display_name": item.get(
                "display_label",
                item.get("model_prompt", item["label"]).replace("_", " ").title(),
            ),
            "confidence": item["confidence"],
            "bbox": item["bbox"],
            "is_threat": bool(item.get("is_threat")),
            "threat_level": (
                "HIGH"
                if item.get("is_threat")
                else "REVIEW"
                if item.get("severity") == "REVIEW"
                else "SAFE"
            ),
            "message": item.get("message", "Object detected."),
        })
        if not item.get("is_threat"):
            continue
        item["observed_at"] = datetime.now().astimezone().strftime(
            "%A, %B %d, %Y at %I:%M %p %Z"
        )
        snapshot = engine.record_incident(frame, item, now, source)
        if snapshot:
            email_sent = bool(snapshot["email"].get("sent"))
            alerts.append({
                "triggered": True,
                "object": item["label"],
                "model_prompt": item.get("model_prompt", item["label"]),
                "threat_level": "HIGH",
                "confidence": item["confidence"],
                **snapshot,
                "message": (
                    "An evidence image was saved and emailed to the designated recipient."
                    if email_sent else
                    "An evidence image was saved, but the alert email could not be sent. "
                    f"{snapshot['email'].get('reason', 'Check the email settings.') }"
                ),
            })

    return {
        "width": int(frame.shape[1]),
        "height": int(frame.shape[0]),
        "detections": final_detections,
        "threat_count": sum(bool(item.get("is_threat")) for item in detections),
        "highest_threat": (
            "HIGH"
            if any(item.get("is_threat") for item in detections)
            else "REVIEW"
            if detections
            else "NO MATCH"
        ),
        "threat_alert": alerts[0] if alerts else None,
        "threat_alerts": alerts,
    }
