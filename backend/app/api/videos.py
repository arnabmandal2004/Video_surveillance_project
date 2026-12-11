import json
import shutil
from pathlib import Path
from typing import Literal

import cv2
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse

from app import repository, schemas
from app.config import GENERATED_DIR, UPLOAD_DIR

router = APIRouter(prefix="/api/videos", tags=["videos"])
ALLOWED_EXTENSIONS = {".mp4", ".avi", ".mov", ".mkv", ".webm"}


def require_video(video_id: int) -> dict:
    video = repository.get_video(video_id)
    if video is None:
        raise HTTPException(status_code=404, detail=f"Video {video_id} was not found.")
    return video


def _unlink_managed_file(path_value: str | None, root: Path) -> None:
    if not path_value:
        return
    path = Path(path_value)
    try:
        path.resolve().relative_to(root.resolve())
    except (OSError, ValueError):
        return
    if path.is_file():
        path.unlink(missing_ok=True)


@router.post("/upload", response_model=schemas.VideoOut, status_code=201)
def upload_video(file: UploadFile = File(...)):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Choose a video file to upload.")

    filename = Path(file.filename.replace("\\", "/")).name
    extension = Path(filename).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported video format '{extension or 'unknown'}'. Use MP4, AVI, MOV, MKV, or WebM.",
        )

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    GENERATED_DIR.mkdir(parents=True, exist_ok=True)
    video_id = repository.next_id("videos")
    destination = UPLOAD_DIR / f"{video_id}_{filename}"

    try:
        with destination.open("wb") as output:
            shutil.copyfileobj(file.file, output)
    except Exception:
        destination.unlink(missing_ok=True)
        raise

    try:
        document = repository.create_video(filename, str(destination), video_id=video_id)
    except Exception:
        destination.unlink(missing_ok=True)
        raise

    try:
        preview_path = GENERATED_DIR / f"{video_id}_preview.jpg"
        cap = cv2.VideoCapture(str(destination))
        success, frame = cap.read() if cap.isOpened() else (False, None)
        cap.release()
        if success and frame is not None:
            cv2.imwrite(str(preview_path), frame)
        else:
            print(f"[SentinelAI] Preview generation failed for video {video_id}.")
    except Exception as exc:
        print(f"[SentinelAI] Preview generation failed for video {video_id}: {exc}")
    return document


@router.get("", response_model=schemas.VideoListOut)
def list_videos(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    status: Literal["uploaded", "processing", "completed", "failed"] | None = None,
):
    return {
        "items": repository.list_videos(skip=skip, limit=limit, status=status),
        "skip": skip,
        "limit": limit,
        "count": repository.count_videos(status=status),
    }


@router.get("/{video_id}", response_model=schemas.VideoOut)
def get_video(video_id: int):
    return require_video(video_id)


@router.get("/{video_id}/preview")
def get_video_preview(video_id: int):
    video = require_video(video_id)
    preview_path = GENERATED_DIR / f"{video_id}_preview.jpg"
    if not preview_path.is_file():
        cap = cv2.VideoCapture(video["filepath"])
        success, frame = cap.read() if cap.isOpened() else (False, None)
        cap.release()
        if not success or frame is None or not cv2.imwrite(str(preview_path), frame):
            raise HTTPException(status_code=500, detail="Could not create a preview for this video.")
    return FileResponse(str(preview_path), media_type="image/jpeg", filename=preview_path.name)


@router.get("/{video_id}/events", response_model=list[schemas.EventOut])
def get_video_events(video_id: int, limit: int = Query(default=500, ge=1, le=2000)):
    require_video(video_id)
    return repository.get_events(video_id, limit=limit)


@router.get("/{video_id}/report")
def get_video_report(video_id: int):
    video = require_video(video_id)
    report_path = GENERATED_DIR / f"{video_id}_report.json"
    if report_path.is_file():
        try:
            report = json.loads(report_path.read_text(encoding="utf-8"))
            report.update(video_id=video_id, filename=video["filename"], status=video["status"])
            return report
        except (json.JSONDecodeError, OSError):
            pass

    events = repository.get_events(video_id)
    event_counts: dict[str, int] = {}
    for event in events:
        event_counts[event["event_type"]] = event_counts.get(event["event_type"], 0) + 1

    cap = cv2.VideoCapture(video["filepath"])
    frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) if cap.isOpened() else 0
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0) if cap.isOpened() else 0.0
    cap.release()
    return {
        "video_id": video_id,
        "filename": video["filename"],
        "status": video["status"],
        "video": {"frames": frames, "fps": fps, "duration_seconds": frames / fps if fps else 0.0},
        "tracking": {"unique_tracks": 0, "total_track_observations": 0},
        "context_assessment": {
            "expected_shooting_range_detected": False,
            "expected_use_context_verified": False,
            "expected_use_contexts": [],
            "scene": "unavailable",
            "scene_consistent": False,
            "scene_explanation": "This report predates scene consistency checks. Reanalyze the video for a scene assessment.",
            "scene_confidence": 0.0,
            "scene_share": 0.0,
            "sampled_frames": 0,
            "leading_scenes": [],
            "explanation": "This saved report does not include a setting estimate yet. Analyze the recording again to add one.",
            "method": "Scene summary unavailable for this report",
        },
        "objects": {"unique_objects_by_class": {}, "track_observations_by_class": {}},
        "events": event_counts,
        "totals": {"unique_object_tracks": 0, "track_observations": 0, "events": len(events)},
        "annotated_video_url": f"/generated/{video_id}_annotated.mp4" if video.get("annotated_video_path") else None,
        "preview_url": f"/api/videos/{video_id}/preview",
        "report_url": f"/generated/{video_id}_report.json" if report_path.is_file() else None,
    }


@router.delete("/{video_id}")
def delete_video(video_id: int):
    video = require_video(video_id)
    if video["status"] == "processing":
        raise HTTPException(status_code=409, detail="Cannot delete a video while its analysis is processing.")

    for event in repository.get_events(video_id):
        for part in (event.get("message") or "").split(";"):
            part = part.strip()
            if part.startswith("snapshot=/generated/threats/"):
                filename = Path(part.split("/", 3)[-1]).name
                _unlink_managed_file(str(GENERATED_DIR / "threats" / filename), GENERATED_DIR / "threats")

    _unlink_managed_file(video.get("filepath"), UPLOAD_DIR)
    _unlink_managed_file(video.get("annotated_video_path"), GENERATED_DIR)
    for name in (f"{video_id}_preview.jpg", f"{video_id}_report.json", f"{video_id}_events.json"):
        _unlink_managed_file(str(GENERATED_DIR / name), GENERATED_DIR)
    repository.delete_video_records(video_id)
    return {"deleted": True, "video_id": video_id}
