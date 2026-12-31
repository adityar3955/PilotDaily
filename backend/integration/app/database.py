import os
from pathlib import Path
from dotenv import load_dotenv
from functools import lru_cache

import sqlalchemy as sa
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

load_dotenv(Path(__file__).resolve().parents[1] / ".env", interpolate=False)

metadata = sa.MetaData(schema="pilotdaily_integration")
channels = sa.Table(
    "channels", metadata,
    sa.Column("subject", sa.String, primary_key=True),
    sa.Column("channel_id", sa.String, nullable=False),
    sa.Column("title", sa.String, nullable=False),
    sa.Column("credential", sa.LargeBinary, nullable=False),
)
flows = sa.Table(
    "oauth_flows", metadata,
    sa.Column("state", sa.String, primary_key=True),
    sa.Column("subject", sa.String, nullable=False),
    sa.Column("verifier", sa.String, nullable=False),
    sa.Column("expires", sa.DateTime(timezone=True), nullable=False),
)


@lru_cache
def engine():
    url = make_url(os.environ["INTEGRATION_DATABASE_URL"]).set(drivername="postgresql+psycopg")
    if url.host not in ("localhost", "127.0.0.1", "::1") and not url.query.get("sslmode","").startswith("verify-"):
        url = url.update_query_dict({"sslmode": "require"})
    return sa.create_engine(url, poolclass=NullPool, connect_args={"connect_timeout": 5})
