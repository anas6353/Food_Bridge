import os
from pathlib import Path

from dotenv import load_dotenv


BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / '.env')


def _int_env(name, default):
    value = os.getenv(name)
    if value is None or not value.strip():
        return default
    try:
        return int(value)
    except ValueError as exc:
        raise RuntimeError(f'{name} must be an integer') from exc


def _bool_env(name, default=False):
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {'1', 'true', 'yes', 'on'}


class Config:
    MONGO_URI = os.getenv('MONGO_URI', '').strip()
    DB_NAME = os.getenv('DB_NAME', 'FoodBridge').strip() or 'FoodBridge'
    MONGO_SERVER_SELECTION_TIMEOUT_MS = _int_env('MONGO_SERVER_SELECTION_TIMEOUT_MS', 3000)

    SECRET_KEY = os.getenv('JWT_SECRET', '').strip()
    JWT_SECRET = SECRET_KEY
    JWT_EXPIRY_SECONDS = _int_env('JWT_EXPIRY_SECONDS', 3600)

    GEMINI_KEY = os.getenv('GEMINI_KEY', '').strip()
    GEMINI_MODEL = os.getenv('GEMINI_MODEL', '').strip()

    MAX_CONTENT_LENGTH = _int_env('MAX_CONTENT_LENGTH', 1024 * 1024)
    CACHE_TYPE = 'SimpleCache'
    CACHE_DEFAULT_TIMEOUT = _int_env('CACHE_DEFAULT_TIMEOUT', 30)
    RATELIMIT_STORAGE_URI = os.getenv('RATELIMIT_STORAGE_URI', 'memory://')
    RATELIMIT_DEFAULT = os.getenv('RATELIMIT_DEFAULT', '300 per minute')

    HOST = os.getenv('HOST', '127.0.0.1')
    PORT = _int_env('PORT', 5000)
    DEBUG = _bool_env('FLASK_DEBUG', False)
    JSON_SORT_KEYS = False
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = 'Lax'
