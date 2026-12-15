from datetime import datetime, timezone
from html import escape
import re
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    field_validator,
    model_validator,
)


ListingType = Literal['donate', 'sell']
UserRole = Literal['user', 'admin']
EMAIL_PATTERN = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')


def normalize_email(value):
    normalized = value.strip().lower()
    if len(normalized) > 254 or not EMAIL_PATTERN.fullmatch(normalized):
        raise ValueError('must be a valid email address')
    return normalized


EmailAddress = Annotated[str, AfterValidator(normalize_email)]


class StrictInput(BaseModel):
    model_config = ConfigDict(extra='forbid')


class ListingCreate(StrictInput):
    title: str = Field(min_length=3, max_length=80)
    description: str = Field(default='', max_length=500)
    type: ListingType
    price: float | None = Field(default=None, allow_inf_nan=False)
    qty: StrictInt = Field(ge=1)
    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)
    lng: float = Field(ge=-180, le=180, allow_inf_nan=False)
    hours: StrictInt = Field(default=24, ge=1, le=72)
    expires_at: datetime | None = None

    @field_validator('title', 'description', mode='before')
    @classmethod
    def strip_text(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator('title', 'description')
    @classmethod
    def escape_text(cls, value):
        return escape(value, quote=True)

    @field_validator('price', 'lat', 'lng', mode='before')
    @classmethod
    def reject_booleans(cls, value):
        if isinstance(value, bool):
            raise ValueError('must be a number')
        return value

    @field_validator('expires_at')
    @classmethod
    def normalize_expires_at(cls, value):
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)

    @model_validator(mode='after')
    def validate_price_for_type(self):
        if self.type == 'donate':
            if self.price is not None and self.price != 0:
                raise ValueError('donate listings must omit price or use 0')
        elif self.price is None or self.price <= 0:
            raise ValueError('sell listings must have a price greater than 0')
        return self

    @property
    def location(self):
        return {'type': 'Point', 'coordinates': [self.lng, self.lat]}


class UserCreate(StrictInput):
    name: str = Field(min_length=2, max_length=80)
    email: EmailAddress
    password: str = Field(min_length=8, max_length=72)

    @field_validator('name', mode='before')
    @classmethod
    def strip_name(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator('name')
    @classmethod
    def escape_name(cls, value):
        return escape(value, quote=True)

    @field_validator('password')
    @classmethod
    def validate_password(cls, value):
        if not value.strip():
            raise ValueError('password cannot be blank')
        if len(value.encode('utf-8')) > 72:
            raise ValueError('password must be at most 72 bytes')
        return value


class UserLogin(StrictInput):
    email: EmailAddress
    password: str = Field(min_length=1, max_length=72)


class UserOut(BaseModel):
    model_config = ConfigDict(extra='forbid')

    id: str
    name: str
    email: EmailAddress
    role: UserRole
    is_active: bool
    created_at: datetime


class OrderCreate(StrictInput):
    listing_id: str = Field(min_length=1)
    qty: StrictInt = Field(ge=1)


class UserActiveUpdate(StrictInput):
    is_active: StrictBool


class AiTitleInput(StrictInput):
    title: str = Field(min_length=3, max_length=80)

    @field_validator('title', mode='before')
    @classmethod
    def normalize_title(cls, value):
        if isinstance(value, str):
            return ' '.join(value.split())
        return value


class AiPriceRequest(AiTitleInput):
    qty: StrictInt = Field(ge=1)
