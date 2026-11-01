from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError

from app.database import close_database, connect_database
from app.config import CORS_ORIGINS, GENERATED_DIR

from app.api import (
    videos,
    analysis,
    events,
    alerts,
    live,
)


# ============================================================
# APP
# ============================================================

logger = logging.getLogger("sentinelai.api")


@asynccontextmanager
async def lifespan(_: FastAPI):
    connect_database()
    logger.info("MongoDB Atlas connected; SentinelAI API is ready.")
    try:
        yield
    finally:
        close_database()


app = FastAPI(title="SentinelAI API", version="2.0.0", lifespan=lifespan)


# ============================================================
# CORS
# ============================================================

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ============================================================
# STATIC GENERATED FILES
# ============================================================

GENERATED_DIR.mkdir(
    parents=True,
    exist_ok=True,
)

app.mount(
    "/generated",
    StaticFiles(
        directory=str(GENERATED_DIR)
    ),
    name="generated",
)


# ============================================================
# ROUTERS
# ============================================================

app.include_router(
    videos.router
)

app.include_router(
    analysis.router
)

app.include_router(
    events.router
)

app.include_router(
    alerts.router
)

app.include_router(
    live.router
)


@app.exception_handler(PyMongoError)
async def mongo_error_handler(_: Request, exc: PyMongoError):
    logger.error("MongoDB operation failed: %s", type(exc).__name__)
    return JSONResponse(
        status_code=503,
        content={"detail": "Database request failed. Check the MongoDB Atlas connection and try again."},
    )


# ============================================================
# ROOT
# ============================================================

@app.get("/")
def root():

    return {
        "status": "ok",
        "service": "SentinelAI API",
        "database": "MongoDB Atlas",
    }
