"""MongoDB Atlas client lifecycle and collection indexes."""

from pymongo import MongoClient
from pymongo.server_api import ServerApi

from app.config import (
    MONGODB_DATABASE,
    MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    MONGODB_URI,
)

_client: MongoClient | None = None
_database = None


def connect_database() -> None:
    """Connect once at startup, verify Atlas access, and prepare indexes."""
    global _client, _database
    if not MONGODB_URI:
        raise RuntimeError(
            "MONGODB_URI is missing. Copy .env.example to .env and add your "
            "MongoDB Atlas connection string before starting the backend."
        )
    if not MONGODB_URI.startswith(("mongodb://", "mongodb+srv://")):
        raise RuntimeError("MONGODB_URI must begin with mongodb:// or mongodb+srv://.")
    if not MONGODB_DATABASE:
        raise RuntimeError("MONGODB_DATABASE must be a non-empty database name.")

    client = MongoClient(
        MONGODB_URI,
        server_api=ServerApi("1"),
        serverSelectionTimeoutMS=MONGODB_SERVER_SELECTION_TIMEOUT_MS,
        connectTimeoutMS=MONGODB_SERVER_SELECTION_TIMEOUT_MS,
        appname="SentinelAI",
    )
    try:
        client.admin.command("ping")
        database = client[MONGODB_DATABASE]
        database.videos.create_index("id", unique=True)
        database.videos.create_index([("uploaded_at", -1)])
        database.events.create_index("id", unique=True)
        database.events.create_index([("video_id", 1), ("timestamp", 1)])
        database.alerts.create_index("id", unique=True)
        database.alerts.create_index([("video_id", 1), ("timestamp", -1)])
    except Exception as exc:
        client.close()
        raise RuntimeError(
            "Could not connect to MongoDB Atlas. Check MONGODB_URI, the Atlas database user, "
            "and the cluster IP access list."
        ) from exc

    _client = client
    _database = database


def close_database() -> None:
    global _client, _database
    if _client is not None:
        _client.close()
    _client = None
    _database = None


def get_database():
    if _database is None:
        raise RuntimeError("MongoDB is not connected; backend startup did not complete.")
    return _database
