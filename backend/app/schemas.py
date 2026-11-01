from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class VideoOut(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    filename: str
    status: Literal["uploaded", "processing", "completed", "failed"]
    analysis_error: str | None = None
    uploaded_at: datetime


class EventOut(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    video_id: int
    event_type: str
    track_id: int | None = None
    timestamp: float
    severity: str
    confidence: float
    message: str | None = None


class AlertOut(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    video_id: int
    type: str
    severity: str
    timestamp: float
    track_id: int | None = None
    status: str


class AnalysisStatus(BaseModel):
    video_id: int
    status: str
    message: str | None = None


class VideoListOut(BaseModel):
    items: list[VideoOut]
    skip: int
    limit: int
    count: int


class ApiError(BaseModel):
    detail: str
