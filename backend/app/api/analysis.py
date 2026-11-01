from fastapi import APIRouter, BackgroundTasks, HTTPException

from app import repository, schemas
from app.services.analysis_service import run_analysis

router = APIRouter(prefix="/api/videos", tags=["analysis"])


@router.post("/{video_id}/analyze", response_model=schemas.AnalysisStatus, status_code=202)
def analyze_video(video_id: int, background_tasks: BackgroundTasks):
    video = repository.get_video(video_id)
    if video is None:
        raise HTTPException(status_code=404, detail=f"Video {video_id} was not found.")
    if video["status"] == "processing":
        raise HTTPException(status_code=409, detail="Analysis is already running for this video.")

    repository.update_video(video_id, status="processing", error=None)
    background_tasks.add_task(run_analysis, video_id, video["filepath"])
    return schemas.AnalysisStatus(
        video_id=video_id,
        status="processing",
        message="Analysis started.",
    )
