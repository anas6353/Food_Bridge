from pymongo import MongoClient, UpdateOne

from config import Config


def snapshot_location(listing):
    location = listing.get('location') or {}
    coordinates = location.get('coordinates')
    if not isinstance(coordinates, list) or len(coordinates) != 2:
        coordinates = []
    return {
        'label': location.get('label') or 'Location not set',
        'coordinates': coordinates,
    }


def main():
    client = MongoClient(Config.MONGO_URI, serverSelectionTimeoutMS=3000)
    try:
        db = client[Config.DB_NAME]

        listing_result = db.listings.update_many(
            {'location.label': {'$exists': False}},
            {'$set': {'location.label': 'Location not set'}},
        )
        print(f'Listings updated with default label: {listing_result.modified_count}')

        pipeline = [
            {'$match': {'listing_title': {'$exists': False}}},
            {
                '$lookup': {
                    'from': 'listings',
                    'localField': 'listing_id',
                    'foreignField': '_id',
                    'as': 'listing',
                }
            },
            {'$unwind': {'path': '$listing', 'preserveNullAndEmptyArrays': True}},
            {
                '$lookup': {
                    'from': 'users',
                    'localField': 'listing.owner_id',
                    'foreignField': '_id',
                    'as': 'seller',
                }
            },
            {'$unwind': {'path': '$seller', 'preserveNullAndEmptyArrays': True}},
            {'$project': {'listing': 1, 'seller.name': 1}},
        ]

        checked = 0
        updated = 0
        skipped = 0
        operations = []
        for order in db.orders.aggregate(pipeline, allowDiskUse=True):
            checked += 1
            listing = order.get('listing')
            if not listing:
                skipped += 1
                continue
            seller = order.get('seller') or {}
            operations.append(UpdateOne(
                {'_id': order['_id']},
                {
                    '$set': {
                        'listing_title': listing.get('title') or 'Unknown item',
                        'listing_type': listing.get('type'),
                        'price_each': float(listing.get('price') or 0),
                        'location': snapshot_location(listing),
                        'seller_name': seller.get('name') or 'Unknown seller',
                    }
                },
            ))
            if len(operations) == 500:
                result = db.orders.bulk_write(operations, ordered=False)
                updated += result.modified_count
                operations.clear()
        if operations:
            result = db.orders.bulk_write(operations, ordered=False)
            updated += result.modified_count

        print(f'Orders checked without snapshots: {checked}')
        print(f'Orders updated from existing listings: {updated}')
        print(f'Orders skipped because listing no longer exists: {skipped}')
        return 0
    finally:
        client.close()


if __name__ == '__main__':
    raise SystemExit(main())
