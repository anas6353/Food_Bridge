from datetime import datetime, timezone

from flask import Blueprint, current_app, g, jsonify, request
from pydantic import ValidationError
from pymongo import ReturnDocument
from pymongo.errors import PyMongoError

from errors import api_error, validation_error
from extensions import cache, get_db
from schemas import OrderCreate
from utils.auth import login_required
from utils.objectid import to_object_id
from utils.pagination import pagination_meta, parse_pagination
from utils.serializers import serialize_value


orders_bp = Blueprint('orders', __name__, url_prefix='/api/orders')


class OrderConflict(Exception):
    pass


@orders_bp.post('')
@login_required
def create_order():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return api_error('BAD_REQUEST', 'JSON body required.', 400)

    try:
        data = OrderCreate(**payload)
    except ValidationError as exc:
        return validation_error(exc, 422)

    try:
        listing_id = to_object_id(data.listing_id, 'listing_id')
    except ValueError as exc:
        return api_error('INVALID_ID', str(exc), 400)

    db = get_db()
    listing = db.listings.find_one({'_id': listing_id}, {'owner_id': 1})
    if listing is None:
        return api_error('NOT_FOUND', 'Listing not found.', 404)

    buyer_id = g.current_user['_id']
    if listing['owner_id'] == buyer_id:
        return api_error('FORBIDDEN', 'You cannot buy your own listing.', 403)

    seller = db.users.find_one({'_id': listing['owner_id']}, {'name': 1})
    seller_name = (seller or {}).get('name') or 'Unknown seller'

    now = datetime.now(timezone.utc)
    order_filter = {  #Concurrency
        '_id': listing_id,
        'status': 'active',
        'qty_left': {'$gte': data.qty},
    }
    quantity_update = {'$inc': {'qty_left': -data.qty}}
    projection = {
        'title': 1,
        'type': 1,
        'price': 1,
        'owner_id': 1,
        'qty_left': 1,
        'location': 1,
    }

    if current_app.extensions.get('transactions_supported'):
        order = _create_order_with_transaction(
            db,
            order_filter,
            quantity_update,
            projection,
            buyer_id,
            data.qty,
            now,
            seller_name,
        )
        if order is None:
            return api_error('CONFLICT', 'Listing is unavailable.', 409)
    else:
        order = _create_order_atomic(
            db,
            order_filter,
            quantity_update,
            projection,
            buyer_id,
            data.qty,
            now,
            seller_name,
        )
        if order is None:
            return api_error('CONFLICT', 'Listing is unavailable.', 409)

    cache.clear()
    return jsonify({'order': _public_order(order)}), 201


def _new_order(updated, buyer_id, qty, now, seller_name):
    price_each = float(updated.get('price') or 0)
    listing_location = updated.get('location') or {}
    coordinates = listing_location.get('coordinates')
    if not isinstance(coordinates, list) or len(coordinates) != 2:
        coordinates = []
    return {
        'listing_id': updated['_id'],
        'buyer_id': buyer_id,
        'seller_id': updated['owner_id'],
        'listing_title': updated.get('title') or 'Unknown item',
        'listing_type': updated.get('type'),
        'price_each': price_each,
        'location': {
            'label': listing_location.get('label') or 'Location not recorded',
            'coordinates': coordinates,
        },
        'seller_name': seller_name,
        'qty': qty,
        'total_price': price_each * qty,
        'status': 'confirmed',
        'created_at': now,
    }


def _public_order(order):
    order_id = str(order.get('_id') or '')
    listing_location = order.get('location') or {}
    coordinates = listing_location.get('coordinates')
    if not isinstance(coordinates, list) or len(coordinates) != 2:
        coordinates = []

    qty = order.get('qty') or 0
    total_price = float(order.get('total_price') or 0)
    price_each = order.get('price_each')
    if price_each is None and qty:
        price_each = total_price / qty

    return {
        'id': order_id,
        'order_no': order_id[-6:].upper(),
        'listing_title': order.get('listing_title') or 'Unknown item',
        'listing_type': order.get('listing_type'),
        'price_each': float(price_each) if price_each is not None else None,
        'qty': qty,
        'total_price': total_price,
        'status': order.get('status') or 'confirmed',
        'created_at': serialize_value(order.get('created_at')),
        'seller_name': order.get('seller_name') or 'Unknown seller',
        'location': {
            'label': listing_location.get('label') or 'Location not recorded',
            'coordinates': coordinates,
        },
    }


def _create_order_with_transaction(
    db,
    order_filter,
    quantity_update,
    projection,
    buyer_id,
    qty,
    now,
    seller_name,
):
    try:
        with db.client.start_session() as session:
            with session.start_transaction():
                updated = db.listings.find_one_and_update(
                    order_filter,
                    quantity_update,
                    projection=projection,
                    return_document=ReturnDocument.AFTER,
                    session=session,
                )
                if updated is None:
                    raise OrderConflict()

                order = _new_order(updated, buyer_id, qty, now, seller_name)
                result = db.orders.insert_one(order, session=session)
                order['_id'] = result.inserted_id

                if updated['qty_left'] == 0:
                    db.listings.update_one(
                        {'_id': updated['_id'], 'qty_left': 0},
                        {'$set': {'status': 'sold_out'}},
                        session=session,
                    )
                return order
    except OrderConflict:
        return None


def _create_order_atomic(
    db,
    order_filter,
    quantity_update,
    projection,
    buyer_id,
    qty,
    now,
    seller_name,
):
    updated = db.listings.find_one_and_update(
        order_filter,
        quantity_update,
        projection=projection,
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        return None

    order = _new_order(updated, buyer_id, qty, now, seller_name)
    inserted_id = None
    try:
        result = db.orders.insert_one(order)
        inserted_id = result.inserted_id
        order['_id'] = inserted_id

        if updated['qty_left'] == 0:
            db.listings.update_one(
                {'_id': updated['_id'], 'qty_left': 0},
                {'$set': {'status': 'sold_out'}},
            )
    except PyMongoError:
        if inserted_id is not None:
            db.orders.delete_one({'_id': inserted_id})
        db.listings.update_one(
            {'_id': updated['_id']},
            {'$inc': {'qty_left': qty}, '$set': {'status': 'active'}},
        )
        raise
    return order


@orders_bp.get('/mine')
@login_required
def my_orders():
    try:
        pagination = parse_pagination({
            'page': request.args.get('page', 1),
            'per_page': request.args.get('limit', 20),
        })
    except ValueError as exc:
        return api_error('VALIDATION_ERROR', str(exc), 400)

    db = get_db()
    query = {'buyer_id': g.current_user['_id']}
    total = db.orders.count_documents(query)
    orders = db.orders.find(
        query,
        {
            '_id': 1,
            'listing_id': 1,
            'buyer_id': 1,
            'seller_id': 1,
            'qty': 1,
            'listing_title': 1,
            'listing_type': 1,
            'price_each': 1,
            'total_price': 1,
            'status': 1,
            'created_at': 1,
            'seller_name': 1,
            'location': 1,
        },
    ).sort('created_at', -1).skip(pagination.skip).limit(pagination.limit)

    meta = pagination_meta(pagination, total)
    return jsonify({
        'items': [_public_order(order) for order in orders],
        'page': meta['page'],
        'limit': meta['per_page'],
        'total': meta['total'],
        'pages': meta['pages'],
    })
