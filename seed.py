import argparse
import math
import random
import time
from datetime import datetime, timedelta, timezone

from pymongo import MongoClient

from config import Config   #Large data
from utils.auth import hash_password


FOOD_TITLES = [
    'Chicken biryani',
    'Vegetable curry',
    'Fresh naan',
    'Rice and lentils',
    'Beef pulao',
    'Fruit platter',
    'Sandwich tray',
    'Chickpea salad',
    'Baked pasta',
    'Chicken karahi',
    'Assorted samosas',
    'Mutton stew',
    'Seasonal fruit',
    'Daal chawal',
    'Roast chicken',
]
DESCRIPTIONS = [
    'Fresh surplus food, packed and ready for pickup.',
    'Prepared today and kept covered before collection.',
    'Good quality surplus portions from a community kitchen.',
    'Please collect promptly and reheat thoroughly before eating.',
]
LOCATION_NAMES = [
    'Gulberg, Lahore',
    'DHA Phase 5, Lahore',
    'Johar Town, Lahore',
    'Model Town, Lahore',
    'Bahria Town, Lahore',
    'Wapda Town, Lahore',
    'Garden Town, Lahore',
    'Iqbal Town, Lahore',
    'Cantt, Lahore',
    'Faisal Town, Lahore',
    'Samanabad, Lahore',
    'Township, Lahore',
]


def random_nearby_point(lat, lng):
    distance = 15000 * math.sqrt(random.random())
    bearing = random.uniform(0, 2 * math.pi)
    lat_offset = distance * math.cos(bearing) / 111320
    lng_scale = 111320 * max(0.2, math.cos(math.radians(lat)))
    lng_offset = distance * math.sin(bearing) / lng_scale
    return [lng + lng_offset, lat + lat_offset]


def ensure_seed_owner(db):
    email = 'seed@foodbridge.local'
    owner = db.users.find_one({'email': email}, {'_id': 1})
    if owner is not None:
        return owner['_id']

    result = db.users.insert_one({
        'name': 'Community Seed Kitchen',
        'email': email,
        'password_hash': hash_password('foodbridge-seed-owner'),
        'role': 'user',
        'is_active': True,
        'created_at': datetime.now(timezone.utc),
    })
    return result.inserted_id


def build_listing(owner_id, lat, lng, now):
    listing_type = random.choice(['donate', 'sell'])
    qty = random.randint(1, 20)
    title = random.choice(FOOD_TITLES) + ' #' + str(random.randint(1, 9999))
    return {
        'owner_id': owner_id,
        'title': title,
        'description': random.choice(DESCRIPTIONS),
        'type': listing_type,
        'price': 0 if listing_type == 'donate' else random.randint(50, 1500),
        'qty': qty,
        'qty_left': qty,
        'location': {
            'type': 'Point',
            'coordinates': random_nearby_point(lat, lng),
            'label': random.choice(LOCATION_NAMES),
        },
        'status': 'active',
        'created_at': now - timedelta(seconds=random.uniform(0, 7 * 86400)),
        'expires_at': now + timedelta(hours=random.uniform(1, 72)),
        'seed': True,
    }


def main():
    parser = argparse.ArgumentParser(description='Seed FoodBridge listings.')
    parser.add_argument('--lat', type=float, default=31.5204)
    parser.add_argument('--lng', type=float, default=74.3587)
    parser.add_argument('--count', type=int, default=50000)
    parser.add_argument('--clear', action='store_true')
    args = parser.parse_args()

    if args.count < 0:
        parser.error('--count must be zero or greater')
    if not -90 <= args.lat <= 90 or not -180 <= args.lng <= 180:
        parser.error('coordinates are out of range')

    client = MongoClient(Config.MONGO_URI, serverSelectionTimeoutMS=3000)
    try:
        db = client[Config.DB_NAME]
        started = time.perf_counter()
        if args.clear:
            deleted = db.listings.delete_many({'seed': True}).deleted_count
            elapsed = time.perf_counter() - started
            print(f'Cleared {deleted} seed listings in {elapsed:.2f}s.')
            return 0

        owner_id = ensure_seed_owner(db)
        now = datetime.now(timezone.utc)
        batch = []
        inserted = 0
        for _ in range(args.count):
            batch.append(build_listing(owner_id, args.lat, args.lng, now))
            if len(batch) == 5000:
                db.listings.insert_many(batch, ordered=False)
                inserted += len(batch)
                batch.clear()
        if batch:
            db.listings.insert_many(batch, ordered=False)
            inserted += len(batch)

        elapsed = time.perf_counter() - started
        print(f'Inserted {inserted} seed listings in {elapsed:.2f}s.')
        return 0
    finally:
        client.close()


if __name__ == '__main__':
    raise SystemExit(main())
