"""Configure this workstation without displaying database credentials."""
import os
from getpass import getpass

from sqlalchemy.engine import make_url
from app.database import SHARED_FILE, database_engine


def configure():
    if "IDENTITY_DATABASE_URL" in os.environ:
        raise SystemExit("IDENTITY_DATABASE_URL already overrides workstation settings.")
    pending = SHARED_FILE.with_suffix(".pending")
    if pending.exists():
        raw = pending.read_text(encoding="utf8").strip()
    else:
        raw = getpass("Paste the Supabase Session pooler URI (hidden): ").strip()
    try:
        url = make_url(raw)
    except ValueError:
        raise SystemExit("Invalid database URI.") from None
    if not (url.host or "").endswith(".pooler.supabase.com") or url.port != 5432:
        raise SystemExit("Use the Supabase Session pooler URI on port 5432.")
    if not (url.username or "").startswith("pilotdaily_identity."):
        raise SystemExit("Replace postgres. with pilotdaily_identity. in the username.")
    if not url.password or url.password in ("[YOUR-PASSWORD]", "[YOUR-DATABASE-PASSWORD]"):
        url = url.set(password=getpass("Identity database role password: "))
    db = database_engine(url)
    with db.connect() as conn:
        conn.exec_driver_sql("SELECT 1")
    SHARED_FILE.write_text(url.render_as_string(hide_password=False), encoding="utf8")
    pending.unlink(missing_ok=True)
    print("Connected to pilotdaily_identity. Run Alembic before starting Identity.")


if __name__ == "__main__":
    configure()
