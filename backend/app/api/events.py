from fastapi import APIRouter, Query

from app import repository, schemas

router = APIRouter(prefix="/api/events", tags=["events"])


@router.get("", response_model=list[schemas.EventOut])
def list_events(
    video_id: int | None = Query(default=None, gt=0),
    limit: int = Query(default=200, ge=1, le=1000),
):
    return repository.list_events(video_id=video_id, limit=limit)
