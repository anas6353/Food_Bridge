from datetime import datetime, timedelta, timezone

from flask import Blueprint, g, jsonify, request
from pydantic import ValidationError

from errors import api_error, validation_error
from extensions import cache, get_db
from schemas import UserActiveUpdate
from utils.auth import roles_required
from utils.objectid import to_object_id
from utils.pagination import pagination_meta, parse_pagination
from utils.serializers import serialize_doc, serialize_docs


admin_bp = Blueprint('admin', __name__, url_prefix='/api/admin')
STATS_CACHE_KEY = 'admin:stats:v1'


@admin_bp.get('/users')
@roles_required('admin')
def list_users():
    try:
        pagination = parse_pagination({
            'page': request.args.get('page', 1),
            'per_page': request.args.get('limit', 20),
        })
    except ValueError as exc:
        return api_error('VALIDATION_ERROR', str(exc), 400)

    db = get_db()
    total = db.users.count_documents({})
    users = db.users.find(
        {},
        {
            '_id': 1,
            'name': 1,
            'email': 1,
            'role': 1,
            'is_active': 1,
            'created_at': 1,
        },
    ).sort('created_at', -1).skip(pagination.skip).limit(pagination.limit)

    meta = pagination_meta(pagination, total)
    return jsonify({
        'items': serialize_docs(users),
        'page': meta['page'],
        'limit': meta['per_page'],
        'total': meta['total'],
        'pages': meta['pages'],
    })


@admin_bp.patch('/users/<user_id>/active')
@roles_required('admin')
def set_user_active(user_id):
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return api_error('BAD_REQUEST', 'JSON body required.', 400)

    try:
        data = UserActiveUpdate(**payload)
    except ValidationError as exc:
        return validation_error(exc, 400)

    try:
        object_id = to_object_id(user_id, 'user_id')
    except ValueError as exc:
        return api_error('INVALID_ID', str(exc), 400)

    db = get_db()
    target = db.users.find_one({'_id': object_id}, {'password_hash': 0})
    if target is None:
        return api_error('NOT_FOUND', 'User not found.', 404)
    if target['_id'] == g.current_user['_id'] and not data.is_active:
        return api_error('FORBIDDEN', 'You cannot deactivate your own account.', 403)

    db.users.update_one(
        {'_id': object_id},
        {'$set': {'is_active': data.is_active}},
    )
    target['is_active'] = data.is_active
    return jsonify({'user': serialize_doc(target)})


@admin_bp.get('/stats')
@roles_required('admin')
def stats():
    cached = cache.get(STATS_CACHE_KEY)
    if cached is not None:
        return jsonify(cached)

    now = datetime.now(timezone.utc)
    seven_days_start = (now - timedelta(days=6)).replace(
        hour=0,
        minute=0,
        second=0,
        microsecond=0,
    )
    pipeline = [
        {
            '$lookup': {
                'from': 'orders',
                'localField': '_id',
                'foreignField': 'listing_id',
                'as': '_orders',
            }
        },
        {
            '$facet': {
                'listing_counts': [
                    {
                        '$group': {
                            '_id': {'type': '$type', 'status': '$status'},
                            'count': {'$sum': 1},
                        }
                    }
                ],
                'order_totals': [
                    {
                        '$project': {
                            'order_count': {'$size': '$_orders'},
                            'revenue': {'$sum': '$_orders.total_price'},
                        }
                    },
                    {
                        '$group': {
                            '_id': None,
                            'total_orders': {'$sum': '$order_count'},
                            'revenue': {'$sum': '$revenue'},
                        }
                    },
                ],
                'top_donors': [
                    {'$match': {'type': 'donate'}},
                    {'$group': {'_id': '$owner_id', 'donations': {'$sum': 1}}},
                    {'$sort': {'donations': -1, '_id': 1}},
                    {'$limit': 5},
                    {
                        '$lookup': {
                            'from': 'users',
                            'localField': '_id',
                            'foreignField': '_id',
                            'as': 'user',
                        }
                    },
                    {'$unwind': '$user'},
                    {'$project': {'_id': 0, 'name': '$user.name'}},
                ],
                'daily_listings': [
                    {'$match': {'created_at': {'$gte': seven_days_start}}},
                    {
                        '$group': {
                            '_id': {
                                '$dateToString': {
                                    'format': '%Y-%m-%d',
                                    'date': '$created_at',
                                    'timezone': 'UTC',
                                }
                            },
                            'count': {'$sum': 1},
                        }
                    },
                    {'$sort': {'_id': 1}},
                ],
            }
        },
    ]

    rows = list(get_db().listings.aggregate(pipeline))
    facets = rows[0] if rows else {}
    by_type = {'donate': 0, 'sell': 0}
    by_status = {'active': 0, 'sold_out': 0, 'expired': 0}
    for item in facets.get('listing_counts', []):
        key = item.get('_id') or {}
        if key.get('type') in by_type:
            by_type[key['type']] += item.get('count', 0)
        if key.get('status') in by_status:
            by_status[key['status']] += item.get('count', 0)

    order_totals = (facets.get('order_totals') or [{}])[0]
    daily_map = {
        item['_id']: item['count']
        for item in facets.get('daily_listings', [])
    }
    daily = []
    for offset in range(7):
        day = (seven_days_start + timedelta(days=offset)).strftime('%Y-%m-%d')
        daily.append({'date': day, 'count': daily_map.get(day, 0)})

    result = {
        'listings': {'by_type': by_type, 'by_status': by_status},
        'orders': {
            'total': order_totals.get('total_orders', 0),
            'revenue': float(order_totals.get('revenue', 0) or 0),
        },
        'top_donors': facets.get('top_donors', []),
        'listings_per_day': daily,
    }
    cache.set(STATS_CACHE_KEY, result, timeout=60)
    return jsonify(result)
