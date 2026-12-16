import base64
import binascii
import math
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
FOOD_TITLE_MESSAGE = 'Food name must contain letters. You can add a code like #003'
FOOD_TITLE_CHARACTERS = set(" .,-#'&()/")
LOCATION_LABEL_MESSAGE = 'Location name must contain at least 2 letters, for example Gulberg.'
LOCATION_LABEL_CHARACTERS = set(" .,-#'&()/")
AVATAR_PREFIXES = ('data:image/jpeg;base64,', 'data:image/png;base64,')
AVATAR_MAX_BYTES = 150 * 1024


def validate_food_title(value):
    if sum(1 for char in value if char.isalpha()) < 2:
        raise ValueError(FOOD_TITLE_MESSAGE)
    for char in value:
        if char.isalpha() or char.isdigit() or char in FOOD_TITLE_CHARACTERS:
            continue
        raise ValueError(
            "Food name can only use letters, numbers, spaces and . , - # ' & ( ) /"
        )


def validate_location_label(value):
    if sum(1 for char in value if char.isalpha()) < 2:
        raise ValueError(LOCATION_LABEL_MESSAGE)
    for char in value:
        if char.isalpha() or char.isdigit() or char in LOCATION_LABEL_CHARACTERS:
            continue
        raise ValueError(
            "Location name can only use letters, numbers, spaces and . , - # ' & ( ) /"
        )


def normalize_email(value):
    normalized = value.strip().lower()
    if len(normalized) > 254 or not EMAIL_PATTERN.fullmatch(normalized):
        raise ValueError('must be a valid email address')
    return normalized


EmailAddress = Annotated[str, AfterValidator(normalize_email)]


class StrictInput(BaseModel):
    model_config = ConfigDict(extra='forbid')

# Validation
class ListingCreate(StrictInput):
    title: str = Field(min_length=3, max_length=80)
    description: str = Field(default='', max_length=500)
    location_label: str = Field(min_length=3, max_length=80)
    type: ListingType
    price: float | None = Field(default=None, allow_inf_nan=False)
    qty: StrictInt = Field(ge=1)
    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)
    lng: float = Field(ge=-180, le=180, allow_inf_nan=False)
    hours: StrictInt = Field(default=24, ge=1, le=72)
    expires_at: datetime | None = None

    @field_validator('title', 'description', 'location_label', mode='before')
    @classmethod
    def strip_text(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator('title')
    @classmethod
    def validate_and_escape_title(cls, value):
        validate_food_title(value)
        return escape(value, quote=True)

    @field_validator('description')
    @classmethod
    def escape_description(cls, value):
        return escape(value, quote=True)

    @field_validator('location_label')
    @classmethod
    def validate_and_escape_location_label(cls, value):
        validate_location_label(value)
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
        return {
            'type': 'Point',
            'coordinates': [self.lng, self.lat],
            'label': self.location_label,
        }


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

    @field_validator('title')
    @classmethod
    def validate_title(cls, value):
        validate_food_title(value)
        return value


class AiPriceRequest(AiTitleInput):
    qty: StrictInt = Field(ge=1)


class ProfileLocation(StrictInput):
    label: str = Field(min_length=1, max_length=80)
    coordinates: list[float] = Field(min_length=2, max_length=2)

    @field_validator('label', mode='before')
    @classmethod
    def strip_label(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator('label')
    @classmethod
    def escape_label(cls, value):
        return escape(value, quote=True)

    @field_validator('coordinates', mode='before')
    @classmethod
    def reject_boolean_coordinates(cls, value):
        if isinstance(value, (list, tuple)) and any(isinstance(item, bool) for item in value):
            raise ValueError('coordinates must be numbers')
        return value

    @field_validator('coordinates')
    @classmethod
    def validate_coordinates(cls, value):
        lng, lat = value
        if not math.isfinite(lat) or not math.isfinite(lng):
            raise ValueError('coordinates must be finite numbers')
        if not -90 <= lat <= 90:
            raise ValueError('lat must be between -90 and 90')
        if not -180 <= lng <= 180:
            raise ValueError('lng must be between -180 and 180')
        return value


class ProfileUpdate(StrictInput):
    name: str | None = Field(default=None, min_length=2, max_length=60)
    bio: str | None = Field(default=None, max_length=200)
    avatar: str | None = Field(default=None, max_length=204900)
    location: ProfileLocation | None = None

    @field_validator('name', 'bio', mode='before')
    @classmethod
    def strip_profile_text(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator('name', 'bio')
    @classmethod
    def escape_profile_text(cls, value):
        if value is None:
            return None
        return escape(value, quote=True)

    @field_validator('avatar')
    @classmethod
    def validate_avatar(cls, value):
        if value is None:
            return None
        prefix = next((item for item in AVATAR_PREFIXES if value.startswith(item)), None)
        if prefix is None:
            raise ValueError('Avatar must be a JPEG or PNG data URL')
        try:
            decoded = base64.b64decode(value[len(prefix):], validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError('Avatar must contain valid base64 image data') from exc
        if len(decoded) > AVATAR_MAX_BYTES:
            raise ValueError('Avatar must be 150 KB or smaller')
        return value

    @model_validator(mode='after')
    def validate_update(self):
        if not self.model_fields_set:
            raise ValueError('Provide at least one profile field')
        if 'name' in self.model_fields_set and self.name is None:
            raise ValueError('name cannot be empty')
        return self
