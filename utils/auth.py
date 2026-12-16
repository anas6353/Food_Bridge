from datetime import datetime, timedelta, timezone
from functools import wraps

import bcrypt
import jwt
from bson import ObjectId
from flask import current_app, g, request

from errors import api_error
from extensions import get_db
from utils.serializers import serialize_value


def hash_password(password):
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')


def verify_password(password, password_hash):
    try:
        return bcrypt.checkpw(password.encode('utf-8'), password_hash.encode('utf-8'))
    except (TypeError, ValueError):
        return False


def create_access_token(user):
    now = datetime.now(timezone.utc)
    expiry = current_app.config['JWT_EXPIRY_SECONDS']
    payload = {
        'sub': str(user['_id']),
        'role': user['role'],
        'iat': now,
        'exp': now + timedelta(seconds=expiry),
    }
    return jwt.encode(payload, current_app.config['JWT_SECRET'], algorithm='HS256')


def public_user(user):
    return {
        'id': str(user['_id']),
        'name': user['name'],
        'email': user['email'],
        'role': user['role'],
        'is_active': user['is_active'],
        'created_at': serialize_value(user['created_at']),
        'bio': user.get('bio', ''),
        'avatar': user.get('avatar'),
        'location': serialize_value(user.get('location')),
    }


def _current_user_from_request():
    if hasattr(g, 'current_user'):
        return g.current_user

    header = request.headers.get('Authorization', '')
    scheme, _, token = header.partition(' ')
    if scheme.lower() != 'bearer' or not token:
        return None

    try:
        payload = jwt.decode(
            token,
            current_app.config['JWT_SECRET'],
            algorithms=['HS256'],
            options={'require': ['sub', 'exp']},
        )
        user_id = ObjectId(payload['sub'])
    except (jwt.PyJWTError, KeyError, TypeError, ValueError):
        return None

    user = get_db().users.find_one({'_id': user_id}, {'password_hash': 0})
    if user is None or not user.get('is_active'):
        return None

    g.current_user = user
    return user


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        user = _current_user_from_request()
        if user is None:
            return api_error('UNAUTHORIZED', 'Authentication required.', 401)
        return view(*args, **kwargs)
    return wrapped


def roles_required(*roles):
    def decorator(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            user = _current_user_from_request()
            if user is None:
                return api_error('UNAUTHORIZED', 'Authentication required.', 401)
            if user.get('role') not in roles:
                return api_error('FORBIDDEN', 'You do not have permission.', 403)
            return view(*args, **kwargs)
        return wrapped
    return decorator
