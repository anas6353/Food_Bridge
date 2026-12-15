import argparse

from pymongo import MongoClient

from config import Config


def find_value(value, key):
    if isinstance(value, dict):
        if key in value:
            return value[key]
        for item in value.values():
            found = find_value(item, key)
            if found is not None:
                return found
    elif isinstance(value, list):
        for item in value:
            found = find_value(item, key)
            if found is not None:
                return found
    return None


def main():
    parser = argparse.ArgumentParser(description='Explain the nearby listings query.')
    parser.add_argument('--lat', type=float, default=31.5204)
    parser.add_argument('--lng', type=float, default=74.3587)
    args = parser.parse_args()

    pipeline = [
        {
            '$geoNear': {
                'near': {'type': 'Point', 'coordinates': [args.lng, args.lat]},
                'distanceField': 'distanceMeters',
                'maxDistance': 10000,
                'query': {'status': 'active'},
                'spherical': True,
            }
        },
        {'$limit': 20},
        {
            '$project': {
                '_id': 1,
                'title': 1,
                'type': 1,
                'price': 1,
                'qty_left': 1,
                'location': 1,
                'expires_at': 1,
                'distanceMeters': 1,
            }
        },
    ]

    client = MongoClient(Config.MONGO_URI, serverSelectionTimeoutMS=3000)
    try:
        db = client[Config.DB_NAME]
        explain = db.command(
            'explain',
            {'aggregate': 'listings', 'pipeline': pipeline, 'cursor': {}},
            verbosity='executionStats',
        )
        stats = explain.get('executionStats', {})
        index_name = find_value(explain, 'indexName')
        total_docs = stats.get('totalDocsExamined', find_value(explain, 'totalDocsExamined'))
        returned = stats.get('nReturned', find_value(explain, 'nReturned'))
        elapsed = stats.get('executionTimeMillis', find_value(explain, 'executionTimeMillis'))
        print('Index used:', index_name or 'not reported')
        print('totalDocsExamined:', total_docs)
        print('nReturned:', returned)
        print('executionTimeMillis:', elapsed)
        return 0
    finally:
        client.close()


if __name__ == '__main__':
    raise SystemExit(main())
