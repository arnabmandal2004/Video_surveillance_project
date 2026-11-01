"""Small, explicit MongoDB data-access layer for the REST API and analysis job."""

from datetime import datetime, timezone
from typing import Any

from pymongo import ReturnDocument

from app.database import get_database


def _public(document: dict[str, Any] | None) -> dict[str, Any] | None:
    if document is None:
        return None
    document.pop("_id", None)
    return document


def next_id(collection_name: str) -> int:
    result = get_database().counters.find_one_and_update(
        {"_id": collection_name},
        {"$inc": {"value": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    return int(result["value"])


def get_video(video_id: int) -> dict[str, Any] | None:
    return _public(get_database().videos.find_one({"id": video_id}))


def list_videos(skip: int = 0, limit: int = 20, status: str | None = None):
    query = {"status": status} if status else {}
    cursor = get_database().videos.find(query).sort("uploaded_at", -1).skip(skip).limit(limit)
    return [_public(document) for document in cursor]


def count_videos(status: str | None = None) -> int:
    query = {"status": status} if status else {}
    return get_database().videos.count_documents(query)


def create_video(filename: str, filepath: str, video_id: int | None = None) -> dict[str, Any]:
    document = {
        "id": video_id if video_id is not None else next_id("videos"),
        "filename": filename,
        "filepath": filepath,
        "status": "uploaded",
        "annotated_video_path": None,
        "uploaded_at": datetime.now(timezone.utc),
    }
    get_database().videos.insert_one(document)
    return document


def update_video(video_id: int, **fields: Any) -> dict[str, Any] | None:
    if not fields:
        return get_video(video_id)
    result = get_database().videos.update_one({"id": video_id}, {"$set": fields})
    if result.matched_count == 0:
        return None
    return get_video(video_id)


def delete_video(video_id: int) -> dict[str, Any] | None:
    return _public(get_database().videos.find_one_and_delete({"id": video_id}))


def get_events(video_id: int, limit: int = 200) -> list[dict[str, Any]]:
    cursor = get_database().events.find({"video_id": video_id}).sort("timestamp", 1).limit(limit)
    return [_public(document) for document in cursor]


def list_events(video_id: int | None = None, limit: int = 200) -> list[dict[str, Any]]:
    query = {"video_id": video_id} if video_id is not None else {}
    cursor = get_database().events.find(query).sort("timestamp", -1).limit(limit)
    return [_public(document) for document in cursor]


def create_event(video_id: int, event: dict[str, Any]) -> dict[str, Any]:
    document = {
        "id": next_id("events"),
        "video_id": video_id,
        "event_type": event["event_type"],
        "track_id": event.get("track_id"),
        "timestamp": float(event.get("timestamp", 0.0)),
        "severity": event.get("severity", "warning"),
        "confidence": float(event.get("confidence", 0.0)),
        "message": event.get("message"),
        "created_at": datetime.now(timezone.utc),
    }
    get_database().events.insert_one(document)
    return document


def delete_events(video_id: int) -> None:
    get_database().events.delete_many({"video_id": video_id})


def list_alerts(video_id: int | None = None, limit: int = 200) -> list[dict[str, Any]]:
    query = {"video_id": video_id} if video_id is not None else {}
    cursor = get_database().alerts.find(query).sort("timestamp", -1).limit(limit)
    return [_public(document) for document in cursor]


def create_alert(video_id: int, event: dict[str, Any]) -> dict[str, Any]:
    document = {
        "id": next_id("alerts"),
        "video_id": video_id,
        "type": event["event_type"],
        "severity": event.get("severity", "warning"),
        "timestamp": float(event.get("timestamp", 0.0)),
        "track_id": event.get("track_id"),
        "status": "active",
        "created_at": datetime.now(timezone.utc),
    }
    get_database().alerts.insert_one(document)
    return document


def delete_alerts(video_id: int) -> None:
    get_database().alerts.delete_many({"video_id": video_id})


def delete_video_records(video_id: int) -> None:
    database = get_database()
    database.events.delete_many({"video_id": video_id})
    database.alerts.delete_many({"video_id": video_id})
    database.videos.delete_one({"id": video_id})
