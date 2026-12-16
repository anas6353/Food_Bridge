import math
from datetime import datetime, timedelta, timezone

from flask import Blueprint, g, jsonify, request
from pydantic import ValidationError

from errors import api_error, validation_error
from extensions import cache, get_db, limiter
from schemas import ListingCreate
from utils.auth import login_required
from utils.objectid import to_object_id
from utils.pagination import parse_pagination
from utils.serializers import serialize_doc


listings_bp = Blueprint('listings', __name__, url_prefix='/api/listings')


@listings_bp.post('')
@login_required
def create_listing():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return api_error('BAD_REQUEST', 'JSON body required.', 400)

    try:
        data = ListingCreate(**payload)
    except ValidationError as exc:
        return validation_error(exc, 422)

    now = datetime.now(timezone.utc)
    if data.expires_at is None:
        expires_at = now + timedelta(hours=data.hours)
    else:
        if data.expires_at <= now or data.expires_at > now + timedelta(hours=72):
            return api_error(
                'VALIDATION_ERROR',
                'expires_at must be in the future and within 72 hours.',
                422,
            )
        expires_at = data.expires_at

    listing = {
        'owner_id': g.current_user['_id'],
        'title': data.title,
        'description': data.description,
        'type': data.type,
        'price': 0.0 if data.type == 'donate' else data.price,
        'qty': data.qty,
        'qty_left': data.qty,
        'location': data.location,
        'status': 'active',
        'created_at': now,
        'expires_at': expires_at,
    }
    result = get_db().listings.insert_one(listing)
    listing['_id'] = result.inserted_id
    cache.clear()
    return jsonify({'listing': serialize_doc(listing)}), 201


@listings_bp.get('/nearby')
def nearby_listings():
    try:
        lat = float(request.args['lat'])
        lng = float(request.args['lng'])
    except (KeyError, TypeError, ValueError):
        return api_error('VALIDATION_ERROR', 'lat and lng are required numbers.', 400)

    if not math.isfinite(lat) or not -90 <= lat <= 90:
        return api_error('VALIDATION_ERROR', 'lat must be between -90 and 90.', 400)
    if not math.isfinite(lng) or not -180 <= lng <= 180:
        return api_error('VALIDATION_ERROR', 'lng must be between -180 and 180.', 400)

    listing_type = request.args.get('type')
    if listing_type not in (None, '', 'donate', 'sell'):
        return api_error('VALIDATION_ERROR', 'type must be donate or sell.', 400)

    try:
        pagination = parse_pagination({
            'page': request.args.get('page', 1),
            'per_page': request.args.get('limit', 20),
        })
    except ValueError as exc:
        return api_error('VALIDATION_ERROR', str(exc), 400)

    cache_key = (
        f'nearby:{round(lat, 3)}:{round(lng, 3)}:'
        f'{listing_type or all}:{pagination.page}:{pagination.per_page}'
    )
    cached = cache.get(cache_key)
    if cached is not None:
        return jsonify(cached)

    query = {'status': 'active'}
    if listing_type:
        query['type'] = listing_type
#Aggregation
    pipeline = [
        {
            '$geoNear': {
                'near': {'type': 'Point', 'coordinates': [lng, lat]},
                'distanceField': 'distanceMeters',
                'maxDistance': 10000,
                'query': query,
                'spherical': True,
            }
        },
        {'$sort': {'distanceMeters': 1}},
        {'$skip': pagination.skip},
        {'$limit': pagination.limit},
        {
            '$project': {
                '_id': 1,
                'title': 1,
                'type': 1,
                'price': 1,
                'qty_left': 1,
                'location.label': 1,
                'location.coordinates': 1,
                'expires_at': 1,
                'distanceMeters': 1,
            }
        },
    ]
    items = [serialize_doc(item) for item in get_db().listings.aggregate(pipeline)]
    body = {
        'items': items,
        'page': pagination.page,
        'limit': pagination.per_page,
    }
    cache.set(cache_key, body, timeout=30)
    return jsonify(body)


@listings_bp.delete('/<listing_id>')
@login_required
def delete_listing(listing_id):
    try:
        object_id = to_object_id(listing_id, 'listing_id')
    except ValueError as exc:
        return api_error('INVALID_ID', str(exc), 400)

    db = get_db()
    listing = db.listings.find_one({'_id': object_id}, {'owner_id': 1})
    if listing is None:
        return api_error('NOT_FOUND', 'Listing not found.', 404)

    user = g.current_user
    if user.get('role') != 'admin' and listing['owner_id'] != user['_id']:
        return api_error('FORBIDDEN', 'You do not have permission.', 403)

    db.listings.delete_one({'_id': object_id})
    cache.clear()
    return jsonify({'deleted': True})
