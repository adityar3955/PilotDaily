import base64
import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
import sqlalchemy as sa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel
from sqlalchemy.dialects.postgresql import insert

from .database import channels, engine, flows

app = FastAPI(title="PilotDaily Integration")
scopes = {"https://www.googleapis.com/auth/youtube.readonly",
          "https://www.googleapis.com/auth/youtube.upload"}


def subject(x_identity_key: str = Header(""), x_identity_user: str = Header("")):
    key = os.getenv("IDENTITY_INTERNAL_KEY")
    if not key or not x_identity_user or not secrets.compare_digest(key.encode(), x_identity_key.encode()):
        raise HTTPException(401, "Gateway authentication required")
    return x_identity_user


def cipher():
    return AESGCM(base64.b64decode(os.environ["INTEGRATION_KEY"], validate=True))


def exchange(**fields):
    try:
        result = httpx.post("https://oauth2.googleapis.com/token", timeout=8, data={
            "client_id": os.environ["GOOGLE_CLIENT_ID"],
            "client_secret": os.environ["GOOGLE_CLIENT_SECRET"], **fields})
        if result.status_code == 400 and result.json().get("error") == "invalid_grant":
            raise HTTPException(409, "Reconnect YouTube")
        result.raise_for_status()
        return result.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Google authorization unavailable") from None


def channel(token):
    try:
        result = httpx.get("https://www.googleapis.com/youtube/v3/channels",
                           params={"part": "snippet", "mine": "true"}, timeout=8,
                           headers={"Authorization": "Bearer " + token})
        result.raise_for_status()
        items = result.json().get("items", [])
        if len(items) != 1:
            raise HTTPException(409, "Select one YouTube channel")
        return items[0]
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Channel verification unavailable") from None


@app.get("/health")
def health():
    return {"status": "healthy"}


@app.post("/connect")
def connect(user: str = Depends(subject)):
    required = ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "YOUTUBE_REDIRECT_URI",
                "INTEGRATION_DATABASE_URL", "INTEGRATION_KEY")
    if not all(os.getenv(name) for name in required):
        raise HTTPException(503, "YouTube setup incomplete")
    cipher()
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    now = datetime.now(timezone.utc)
    with engine().begin() as db:
        db.execute(flows.delete().where((flows.c.expires <= now) | (flows.c.subject == user)))
        db.execute(flows.insert().values(state=state, subject=user, verifier=verifier,
                                         expires=now + timedelta(minutes=10)))
    query = urlencode(dict(client_id=os.environ["GOOGLE_CLIENT_ID"], response_type="code",
        redirect_uri=os.environ["YOUTUBE_REDIRECT_URI"], scope=" ".join(sorted(scopes)),
        access_type="offline", prompt="consent", state=state, code_challenge=challenge,
        code_challenge_method="S256"))
    return {"url": "https://accounts.google.com/o/oauth2/v2/auth?" + query}


class Callback(BaseModel):
    state: str
    code: str


@app.post("/callback")
def callback(body: Callback, user: str = Depends(subject)):
    with engine().begin() as db:
        verifier = db.scalar(flows.delete().where(
            flows.c.state == body.state, flows.c.subject == user,
            flows.c.expires > sa.func.now()).returning(flows.c.verifier))
    if not verifier:
        raise HTTPException(400, "Expired or invalid state")
    tokens = exchange(code=body.code, code_verifier=verifier, grant_type="authorization_code",
                      redirect_uri=os.environ["YOUTUBE_REDIRECT_URI"])
    if not scopes.issubset(tokens.get("scope", "").split()) or not tokens.get("refresh_token"):
        raise HTTPException(403, "Grant both permissions and offline access")
    item = channel(tokens["access_token"])
    nonce = os.urandom(12)
    aad = (user + ":" + item["id"]).encode()
    encrypted = nonce + cipher().encrypt(nonce, tokens["refresh_token"].encode(), aad)
    values = dict(channel_id=item["id"], title=item["snippet"]["title"], credential=encrypted)
    with engine().begin() as db:
        db.execute(insert(channels).values(subject=user, **values).on_conflict_do_update(
            index_elements=[channels.c.subject], set_=values))
    return {"connected": True}


@app.get("/status")
def status(user: str = Depends(subject)):
    with engine().connect() as db:
        row = db.execute(sa.select(channels).where(channels.c.subject == user)).first()
    if not row:
        return {"connected": False}
    aad = (user + ":" + row.channel_id).encode()
    refresh = cipher().decrypt(row.credential[:12], row.credential[12:], aad).decode()
    try:
        tokens = exchange(refresh_token=refresh, grant_type="refresh_token")
        item = channel(tokens["access_token"])
    except HTTPException as error:
        if error.status_code == 409:
            return {"connected": False}
        raise
    if item["id"] != row.channel_id or not scopes.issubset(tokens.get("scope", "").split()):
        return {"connected": False}
    return {"connected": True, "channel_id": row.channel_id, "title": row.title}


@app.delete("/disconnect")
def disconnect(user: str = Depends(subject)):
    with engine().begin() as db:
        db.execute(channels.delete().where(channels.c.subject == user))
        db.execute(flows.delete().where(flows.c.subject == user))
    return {"connected": False}
