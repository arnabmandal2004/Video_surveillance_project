"""Idempotently copy existing SentinelAI SQLite metadata into MongoDB Atlas."""

import argparse
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))
sys.path.insert(0, str(PROJECT_ROOT))

from app.database import close_database, connect_database, get_database  # noqa: E402


def _datetime(value: str | None) -> datetime:
    if not value:
        return datetime.now(timezone.utc)
    parsed = datetime.fromisoformat(value)
    return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed


def _copy_table(source: sqlite3.Connection, table: str, collection_name: str) -> int:
    rows = source.execute(f"SELECT * FROM {table}").fetchall()
    target = get_database()[collection_name]
    for row in rows:
        document = dict(row)
        if table == "videos":
            document["uploaded_at"] = _datetime(document.get("uploaded_at"))
        target.replace_one({"id": document["id"]}, document, upsert=True)
    return len(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        type=Path,
        default=BACKEND_DIR / "sentinel.db",
        help="SQLite file to migrate (default: backend/sentinel.db)",
    )
    args = parser.parse_args()
    if not args.source.is_file():
        raise SystemExit(f"SQLite source not found: {args.source}")

    source = sqlite3.connect(args.source)
    source.row_factory = sqlite3.Row
    try:
        connect_database()
        totals = {
            "videos": _copy_table(source, "videos", "videos"),
            "events": _copy_table(source, "events", "events"),
            "alerts": _copy_table(source, "alerts", "alerts"),
        }
        database = get_database()
        for name, collection in (("videos", "videos"), ("events", "events"), ("alerts", "alerts")):
            maximum = database[collection].find_one(sort=[("id", -1)])
            if maximum:
                database.counters.update_one(
                    {"_id": name},
                    {"$max": {"value": int(maximum["id"])}},
                    upsert=True,
                )
        print("SQLite metadata copied to MongoDB Atlas:", totals)
        print("Video files and generated media remain in the local upload/generated folders.")
    finally:
        source.close()
        close_database()


if __name__ == "__main__":
    main()
