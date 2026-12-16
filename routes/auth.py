from datetime import datetime, timezone

from flask import Blueprint, g, jsonify, request
from pydantic import ValidationError
from pymongo.errors import DuplicateKeyError

from errors import api_error, validation_error
from extensions import get_db, limiter
from schemas import ProfileUpdate, UserCreate, UserLogin
from utils.auth import (
    create_access_token,
    hash_password,
    login_required,                 #Access control
    public_user,
    verify_password,
)


auth_bp = Blueprint('auth', __name__, url_prefix='/api/auth')


@auth_bp.post('/register')
@limiter.limit('3 per minute')
def register():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return api_error('BAD_REQUEST', 'JSON body required.', 400)

    try:
        data = UserCreate(**payload)
    except ValidationError as exc:
        return validation_error(exc, 422)

    db = get_db()
    if db.users.find_one({'email': data.email}, {'_id': 1}):
        return api_error('CONFLICT', 'Email is already registered.', 409)

    user = {
        'name': data.name,
        'email': data.email,
        'password_hash': hash_password(data.password),
        'role': 'user',
        'is_active': True,
        'created_at': datetime.now(timezone.utc),
    }
    try:
        result = db.users.insert_one(user)
    except DuplicateKeyError:
        return api_error('CONFLICT', 'Email is already registered.', 409)

    user['_id'] = result.inserted_id
    return jsonify({'user': public_user(user)}), 201


@auth_bp.post('/login')
@limiter.limit('5 per minute')
def login():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return api_error('BAD_REQUEST', 'JSON body required.', 400)

    try:
        data = UserLogin(**payload)
    except ValidationError as exc:
        return validation_error(exc, 400)

    user = get_db().users.find_one({'email': data.email})
    if (
        user is None
        or not user.get('is_active')
        or not verify_password(data.password, user.get('password_hash', ''))
    ):
        return api_error('UNAUTHORIZED', 'Invalid credentials.', 401)

    token = create_access_token(user)
    return jsonify({
        'token': token,
        'expires_in': 3600,                     

        'user': public_user(user),
    })


@auth_bp.get('/me')
@login_required
def me():
    return jsonify({'user': public_user(g.current_user)})


@auth_bp.patch('/me')
@login_required
@limiter.limit('10 per minute')
def update_me():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return api_error('BAD_REQUEST', 'JSON body required.', 400)

    try:
        data = ProfileUpdate(**payload)
    except ValidationError as exc:
        return validation_error(exc, 422)

    update = {}
    if 'name' in data.model_fields_set:
        update['name'] = data.name
    if 'bio' in data.model_fields_set:
        update['bio'] = data.bio or ''
    if 'avatar' in data.model_fields_set:
        update['avatar'] = data.avatar
    if 'location' in data.model_fields_set:
        update['location'] = (
            {
                'label': data.location.label,
                'coordinates': data.location.coordinates,
            }
            if data.location is not None
            else None
        )

    db = get_db()
    db.users.update_one({'_id': g.current_user['_id']}, {'$set': update})
    user = db.users.find_one({'_id': g.current_user['_id']}, {'password_hash': 0})
    return jsonify({'user': public_user(user)})
