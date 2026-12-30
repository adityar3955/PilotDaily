from functools import lru_cache
import os
from pathlib import Path

from sqlalchemy import Column, MetaData, String, Table, create_engine, event
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

ROOT = Path(__file__).resolve().parents[1]
SHARED_FILE = ROOT / ".shared-database-url"
metadata = MetaData()
profiles = Table(
    "user_profiles", metadata,
    Column("supabase_user_id", String, primary_key=True),
    Column("full_name", String(100)),
    Column("phone_number", String(16)),
    Column("preferences", JSONB),
)


def use_identity_schema(connection, _record):
    with connection.cursor() as cursor:
        cursor.execute("SET search_path TO pilotdaily_identity")
        cursor.execute("SELECT current_schema()")
        if cursor.fetchone()[0] != "pilotdaily_identity":
            raise RuntimeError("Create the pilotdaily_identity schema and grant access first.")
    connection.commit()


def database_engine(value):
    url = make_url(value)
    if url.get_backend_name() not in ("postgresql", "postgres"):
        raise ValueError("Expected a PostgreSQL connection string")
    url = url.set(drivername="postgresql+psycopg")
    if url.host in ("localhost", "127.0.0.1", "::1", None):
        return create_engine(url, pool_pre_ping=True)
    if url.port == 6543:
        raise ValueError("Use the Session pooler, not transaction pooling.")
    if url.query.get("sslmode") not in ("verify-ca", "verify-full"):
        url = url.update_query_dict({"sslmode": "require"})
    db = create_engine(url, poolclass=NullPool, connect_args={"connect_timeout": 10})
    event.listen(db, "connect", use_identity_schema)
    return db


@lru_cache
def engine():
    value = os.getenv("IDENTITY_DATABASE_URL")
    if value is None:
        path = SHARED_FILE if SHARED_FILE.exists() else ROOT / ".local-pg" / "database-url"
        value = path.read_text().strip()
    return database_engine(value)
