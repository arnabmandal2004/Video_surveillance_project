from fastapi import APIRouter, HTTPException, Query

from app import repository, schemas

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


@router.post("/test-email")
def test_alert_email():
    """Send a real connectivity test to ALERT_EMAIL_TO using configured SMTP."""
    from app.services.threat_detection_service import send_test_email

    result = send_test_email()
    if not result["sent"]:
        raise HTTPException(status_code=502, detail=result["reason"])
    return {"status": "sent", "recipient": result["recipient"], "message": "Test email sent successfully."}


@router.get("", response_model=list[schemas.AlertOut])
def list_alerts(
    video_id: int | None = Query(default=None, gt=0),
    limit: int = Query(default=200, ge=1, le=1000),
):
    return repository.list_alerts(video_id=video_id, limit=limit)
