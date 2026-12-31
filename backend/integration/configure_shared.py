"""Configure the first Integration workstation for the shared Supabase project."""
import base64
import os
import secrets
from getpass import getpass
from pathlib import Path

from alembic import command
from alembic.config import Config
from dotenv import dotenv_values, set_key
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError

from app.database import engine

ROOT = Path(__file__).resolve().parent
ROLE = "pilotdaily_integration"


def configure():
    os.chdir(ROOT)
    settings = dotenv_values(".env", interpolate=False)
    source = make_url((ROOT.parent / "identity/.shared-database-url").read_text().strip())
    if not source.username.startswith("pilotdaily_identity.") or not source.host.endswith(".pooler.supabase.com"):
        raise SystemExit("Check the Identity Supabase pooler configuration.")
    ref = source.username.split(".", 1)[1]
    password = getpass("Integration database role password (hidden): ")
    if not password:
        raise SystemExit("Password required.")
    url = source.set(username=f"{ROLE}.{ref}", password=password)
    value = url.render_as_string(hide_password=False)
    os.environ["INTEGRATION_DATABASE_URL"] = value
    with engine().connect() as db:
        if db.exec_driver_sql("SELECT current_user").scalar() != ROLE:
            raise SystemExit("Unexpected database role.")
    command.upgrade(Config("alembic.ini"), "head")
    with engine().connect() as db:
        linked = db.exec_driver_sql("SELECT EXISTS(SELECT FROM pilotdaily_integration.channels)").scalar()
        db.exec_driver_sql("SELECT 1 FROM pilotdaily_integration.oauth_flows LIMIT 0")
    if not settings.get("INTEGRATION_KEY"):
        if linked:
            raise SystemExit("Existing channels found. Obtain the shared INTEGRATION_KEY privately before retrying.")
        set_key(".env", "INTEGRATION_KEY", base64.b64encode(secrets.token_bytes(32)).decode())
    set_key(".env", "INTEGRATION_DATABASE_URL", value)
    print("Integration database connected. Both tables verified.")


if __name__ == "__main__":
    try:
        configure()
    except SQLAlchemyError:
        raise SystemExit("Database setup failed. Check the integration role password, permissions and network.") from None
