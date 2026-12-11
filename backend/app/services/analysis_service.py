"""
SentinelAI backend analysis service.

Pipeline:

Uploaded Video
    ↓
VisDrone-trained YOLO11n
    ↓
BoT-SORT tracking
    ↓
Loitering event analysis
    ↓
Annotated video
    ↓
JSON report
    ↓
MongoDB Atlas events / alerts
"""

import json
import sys

from collections import Counter

from pathlib import Path

from typing import List


# ============================================================
# PROJECT PATH
# ============================================================

BACKEND_DIR = (
    Path(__file__)
    .resolve()
    .parent
    .parent
    .parent
)

PROJECT_ROOT = (
    BACKEND_DIR.parent
)

if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(
        0,
        str(PROJECT_ROOT),
    )


# ============================================================
# IMPORTS
# ============================================================

from ml.events.event_engine import (
    EventEngine,
)

from ml.events.loitering import (
    LoiteringDetector,
)

from ml.utils import (
    config,
    video_utils,
)

from app import repository

from app.config import (
    GENERATED_DIR,
)
from app.services.threat_detection_service import get_threat_engine
from ml.tracking.tracker import Tracker


# ============================================================
# HELPER — PERSON
# ============================================================

def is_person_class(
    class_name: str,
) -> bool:

    name = (
        str(class_name)
        .strip()
        .lower()
    )

    return (
        name
        in config.PERSON_CLASS_NAMES
        or
        name
        in config.COCO_PERSON_CLASS_NAMES
    )


# ============================================================
# HELPER — VEHICLE
# ============================================================

def is_vehicle_class(
    class_name: str,
) -> bool:

    name = (
        str(class_name)
        .strip()
        .lower()
    )

    return (
        name
        in config.VEHICLE_CLASS_NAMES
        or
        name
        in config.COCO_VEHICLE_CLASS_NAMES
    )


# ============================================================
# MAIN ANALYSIS
# ============================================================

def run_analysis(
    video_id: int,
    video_path: str,
):
    """
    Runs the actual ML pipeline.

    No restricted-zone UI.
    No manually drawn polygon.
    """

    video = None

    try:

        # ====================================================
        # FIND VIDEO
        # ====================================================

        video = repository.get_video(video_id)

        if not video:
            return

        # Re-analysis replaces this video's previous event/alert rows so that
        # changed detection policy does not leave stale critical verdicts in
        # the UI alongside the new, review-needed results.
        repository.delete_events(video_id)
        repository.delete_alerts(video_id)
        repository.update_video(video_id, status="processing", analysis_error=None)

        # ====================================================
        # OUTPUT PATHS
        # ====================================================

        GENERATED_DIR.mkdir(
            parents=True,
            exist_ok=True,
        )

        output_video_path = (
            GENERATED_DIR
            / f"{video_id}_annotated.mp4"
        )

        output_events_path = (
            GENERATED_DIR
            / f"{video_id}_events.json"
        )

        output_report_path = (
            GENERATED_DIR
            / f"{video_id}_report.json"
        )

        # ====================================================
        # EVENTS
        # ====================================================

        # Restricted zone is intentionally NOT used
        # in the current UI/project MVP.
        #
        # Loitering remains available, but for a
        # 15-second video and a 30-second threshold,
        # it normally produces no events.

        detectors = [
            LoiteringDetector()
        ]

        engine = EventEngine(
            detectors=detectors
        )

        # ====================================================
        # RUN TRACKING + THREAT POLICY
        # ====================================================

        threat_engine = get_threat_engine()
        video_source = f"video-{video_id}"
        threat_engine.reset_stream(video_source)
        shooting_range_detected = threat_engine.scan_expected_range_in_video(
            video_path, video_source
        )
        threat_events = []

        def inspect_frame(frame, frame_idx, timestamp):
            detections = threat_engine.process_frame(
                frame,
                timestamp,
                video_source,
                include_non_threats=True,
            )
            for detection in detections:
                if not detection.get("is_threat"):
                    detection["display_state"] = (
                        "REVIEW"
                        if detection.get("severity") == "REVIEW"
                        else "EXPECTED USE"
                    )
                    continue
                detection["display_state"] = "THREAT"
                snapshot = threat_engine.record_incident(
                    frame, detection, timestamp, video_source
                )
                if snapshot:
                    threat_events.append({
                        "event_type": f"threat_{detection['label']}",
                        "track_id": None,
                        "timestamp": float(timestamp),
                        # A detector match is an alert for human review, not a
                        # verified hostile intent or contextual threat finding.
                        "severity": "warning",
                        "confidence": float(detection["confidence"]),
                        "message": (
                            f"Potential {detection['label']} detection; context not verified "
                            f"(model scene: {detection.get('context', 'unknown')}); "
                            f"snapshot={snapshot['snapshot_url']}; email_sent={snapshot['email']['sent']}"
                        ),
                    })
            return detections

        tracker = Tracker(frame_callback=inspect_frame)

        tracks, events = (
            engine.run_on_video(
                video_path,
                tracker=tracker,
                output_video_path=str(
                    output_video_path
                ),
                output_events_json=str(
                    output_events_path
                ),
            )
        )
        events.extend(threat_events)

        # EventEngine writes its JSON before returning. Rewrite it now so the
        # recorded-video event feed includes the threat events just appended.
        with open(output_events_path, "w", encoding="utf-8") as event_file:
            json.dump(events, event_file, indent=2)

        # ====================================================
        # TRACK STATISTICS
        # ====================================================

        unique_track_ids = {
            int(track["track_id"])
            for track in tracks
            if track.get("track_id")
            is not None
        }

        class_to_track_ids = {}

        observation_counts = Counter()

        for track in tracks:

            class_name = str(
                track.get(
                    "class_name",
                    "unknown",
                )
            ).lower()

            track_id = track.get(
                "track_id"
            )

            observation_counts[
                class_name
            ] += 1

            if track_id is not None:

                class_to_track_ids.setdefault(
                    class_name,
                    set(),
                ).add(
                    int(track_id)
                )

        unique_objects_by_class = {
            class_name: len(track_ids)
            for (
                class_name,
                track_ids
            )
            in class_to_track_ids.items()
        }

        # ====================================================
        # EVENT COUNTS
        # ====================================================

        event_counts = Counter(
            event["event_type"]
            for event in events
        )

        # ====================================================
        # VIDEO INFORMATION
        # ====================================================

        info = (
            video_utils.get_video_info(
                video_path
            )
        )

        # ====================================================
        # PERSON COUNT
        # ====================================================

        person_track_ids = set()

        for track in tracks:

            class_name = str(
                track.get(
                    "class_name",
                    "",
                )
            )

            if is_person_class(
                class_name
            ):

                track_id = track.get(
                    "track_id"
                )

                if track_id is not None:
                    person_track_ids.add(
                        int(track_id)
                    )

        # ====================================================
        # VEHICLE COUNT
        # ====================================================

        vehicle_track_ids = set()

        for track in tracks:

            class_name = str(
                track.get(
                    "class_name",
                    "",
                )
            )

            if is_vehicle_class(
                class_name
            ):

                track_id = track.get(
                    "track_id"
                )

                if track_id is not None:
                    vehicle_track_ids.add(
                        int(track_id)
                    )

        # ====================================================
        # REPORT
        # ====================================================

        report = {
            "video_id":
                video_id,

            "filename":
                video["filename"],

            "status":
                "completed",

            "video": {
                "frames":
                    int(
                        info.frame_count
                    ),

                "fps":
                    float(
                        info.fps
                    ),

                "duration_seconds":
                    float(
                        info.duration_sec
                    ),

                "width":
                    int(
                        info.width
                    ),

                "height":
                    int(
                        info.height
                    ),
            },

            "tracking": {
                "unique_tracks":
                    len(
                        unique_track_ids
                    ),

                "total_track_observations":
                    len(
                        tracks
                    ),
            },

            "context_assessment": {
                "expected_shooting_range_detected": shooting_range_detected,
                "method": "Persistent range-specific tire-backstop prompt across sampled frames",
            },

            "objects": {
                # COCO labels from this general tracker are not validated for
                # security scenes, so do not present them as reliable counts.
                "unique_objects_by_class": {},
                "track_observations_by_class": {},
            },

            "events":
                dict(
                    event_counts
                ),

            "totals": {
                "unique_object_tracks":
                    len(
                        unique_track_ids
                    ),

                "track_observations":
                    len(
                        tracks
                    ),

                "events":
                    len(
                        events
                    ),
            },

            "annotated_video_url":
                (
                    f"/generated/"
                    f"{video_id}_annotated.mp4"
                ),

            "report_url":
                (
                    f"/generated/"
                    f"{video_id}_report.json"
                ),

            "events_url":
                (
                    f"/generated/"
                    f"{video_id}_events.json"
                ),
        }

        # ====================================================
        # SAVE REPORT
        # ====================================================

        with open(
            output_report_path,
            "w",
            encoding="utf-8",
        ) as f:

            json.dump(
                report,
                f,
                indent=2,
            )

        # ====================================================
        # CLEAR OLD EVENTS / ALERTS
        # ====================================================

        repository.delete_events(video_id)
        repository.delete_alerts(video_id)

        # ====================================================
        # SAVE EVENTS
        # ====================================================

        for event in events:

            repository.create_event(video_id, event)
            repository.create_alert(video_id, event)

        # ====================================================
        # COMPLETE
        # ====================================================

        repository.update_video(
            video_id,
            status="completed",
            annotated_video_path=str(output_video_path),
            analysis_error=None,
        )

        print(
            "=" * 60
        )

        print(
            "SENTINEL AI ANALYSIS COMPLETE"
        )

        print(
            "=" * 60
        )

        print(
            f"Video ID: {video_id}"
        )

        print(
            f"Model: {config.MODEL_PATH}"
        )

        print(
            f"Frames: {info.frame_count}"
        )

        print(
            f"Duration: "
            f"{info.duration_sec:.3f}s"
        )

        print(
            "Expected shooting range detected: "
            f"{shooting_range_detected}"
        )

        print(
            f"Unique tracks: "
            f"{len(unique_track_ids)}"
        )

        print(
            f"Track observations: "
            f"{len(tracks)}"
        )

        print(
            f"Events: "
            f"{len(events)}"
        )

        print(
            "=" * 60
        )

    except Exception:

        if video is not None:
            try:
                repository.delete_events(video_id)
                repository.delete_alerts(video_id)
                repository.update_video(
                    video_id,
                    status="failed",
                    analysis_error="Analysis failed. Check the backend log for details.",
                )
            except Exception:
                pass

        raise
