import os
from pathlib import Path
from functools import lru_cache

from sqlalchemy import Column, MetaData, String, Table, create_engine
from sqlalchemy.dialects.postgresql import JSONB

metadata = MetaData()
profiles = Table(
    "user_profiles", metadata,
    Column("supabase_user_id", String, primary_key=True),
    Column("full_name", String(100)),
    Column("phone_number", String(16)),
    Column("preferences", JSONB),
)


@lru_cache
def engine():
    url = os.getenv("IDENTITY_DATABASE_URL")
    if not url:
        url = (Path(__file__).resolve().parents[1] / ".local-pg" / "database-url").read_text().strip()
    return create_engine(url, pool_pre_ping=True)
