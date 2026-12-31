"""Identity endpoints used by the local session gateway."""
import os
import secrets
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .database import engine, profiles
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

router = APIRouter(prefix="/api/v1/me")


async def current_user(x_identity_key: str = Header(default=""), x_identity_user: str = Header(default="")) -> str:
    key = os.getenv("IDENTITY_INTERNAL_KEY")
    if not key:
        raise HTTPException(503, "Identity gateway key is missing")
    if not secrets.compare_digest(key.encode(), x_identity_key.encode()) or not x_identity_user:
        raise HTTPException(401, "Authenticated gateway required")
    return x_identity_user


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Profile(Input):
    full_name: str | None = Field(None, min_length=1, max_length=100)
    phone_number: str | None = Field(None, pattern=r"^\+[1-9][0-9]{6,14}$")


Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]


class ProfilePreferences(Input):
    channel: str | None = Field(None, max_length=80)
    handle: str | None = Field(None, max_length=60)
    niche: str | None = Field(None, max_length=100)
    region: str = Field(pattern="^[A-Z]{2}$")
    language: Label
    timezone: str = "UTC"
    audience_age_groups: list[Label] = Field(default_factory=list, max_length=16)
    categories: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]] = Field(default_factory=list, max_length=32)
    hashtags: list[Label] = Field(default_factory=list, max_length=32)

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ValueError, ZoneInfoNotFoundError):
            raise ValueError("Use an IANA timezone such as Asia/Kolkata") from None
        return value


class Preferences(ProfilePreferences):
    model_config = ConfigDict(validate_default=True)

    @field_validator("categories", "audience_age_groups", mode="after")
    @classmethod
    def require_selection(cls, values):
        if not values:
            raise ValueError("Select at least one value")
        return values


User = Annotated[str, Depends(current_user)]


def read_profile(user):
    with engine().connect() as conn:
        row = conn.execute(select(profiles).where(profiles.c.supabase_user_id == user)).mappings().first()
    return dict(row) if row else {}


def save(user, fields):
    statement = insert(profiles).values(supabase_user_id=user, **fields)
    with engine().begin() as conn:
        conn.execute(statement.on_conflict_do_update(index_elements=[profiles.c.supabase_user_id], set_=fields))


def missing(row):
    remaining = [field for field in ("full_name", "phone_number") if not row.get(field)]
    prefs = row.get("preferences") or {}
    for field in ("channel", "niche", "language", "region", "audience_age_groups"):
        if not prefs.get(field):
            remaining.append(field)
    return remaining


class Settings(Profile):
    preferences: ProfilePreferences


@router.post("/initialize")
def initialize(user: User, initial: Profile):
    statement = insert(profiles).values(supabase_user_id=user, full_name=initial.full_name)
    with engine().begin() as conn:
        conn.execute(statement.on_conflict_do_nothing())
    return settings_response(user)


def settings_response(user):
    row = read_profile(user)
    return {"full_name": row.get("full_name"), "phone_number": row.get("phone_number"),
            "preferences": row.get("preferences")}


@router.put("/settings")
def update_settings(user: User, body: Settings):
    save(user, body.model_dump(exclude_unset=True))
    return settings_response(user)


@router.get("")
def me(user: User):
    row = read_profile(user)
    return {"user_id": user, "full_name": row.get("full_name"), "phone_number": row.get("phone_number"),
            "onboarding_completed": not missing(row)}


@router.patch("")
def update_profile(user: User, changes: Profile):
    fields = changes.model_dump(exclude_unset=True)
    if fields:
        save(user, fields)
    return me(user)


@router.get("/preferences")
def get_preferences(user: User) -> ProfilePreferences | None:
    return read_profile(user).get("preferences")


@router.put("/preferences")
def set_preferences(user: User, body: Preferences) -> Preferences:
    save(user, {"preferences": body.model_dump()})
    return body


@router.get("/onboarding")
def onboarding(user: User):
    remaining = missing(read_profile(user))
    return {"completed": not remaining, "missing": remaining}
