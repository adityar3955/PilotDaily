"""Provision only the project-local development cluster."""
import time
from pathlib import Path
from urllib.parse import urlsplit

import psycopg
from psycopg import sql

local = Path(__file__).parent / ".local-pg"
password = (local / "admin-password").read_text().strip()
role = "pilotdaily_identity"
for attempt in range(30):
    try:
        connection = psycopg.connect(host="127.0.0.1", port=55432, user="postgres",
                                     dbname="postgres", password=password, autocommit=True)
        break
    except psycopg.OperationalError:
        if attempt == 29:
            raise
        time.sleep(1)
with connection:
    if not connection.execute("SELECT 1 FROM pg_roles WHERE rolname=%s", (role,)).fetchone():
        secret = urlsplit((local / "database-url").read_text()).password
        connection.execute(sql.SQL("CREATE ROLE {} LOGIN PASSWORD {}").format(sql.Identifier(role), sql.Literal(secret)))
    if not connection.execute("SELECT 1 FROM pg_database WHERE datname=%s", (role,)).fetchone():
        connection.execute(sql.SQL("CREATE DATABASE {} OWNER {}").format(sql.Identifier(role), sql.Identifier(role)))
