import sys

from pymongo import MongoClient

from config import Config
from schemas import UserCreate
from utils.auth import hash_password
from datetime import datetime, timezone


def main():
    if len(sys.argv) != 3:
        print('Usage: python create_admin.py <email> <password>')
        return 1

    try:
        data = UserCreate(
            name='Administrator',
            email=sys.argv[1],
            password=sys.argv[2],
        )
    except Exception as exc:
        print(f'Invalid admin data: {exc}')
        return 1

    client = MongoClient(Config.MONGO_URI, serverSelectionTimeoutMS=3000)
    try:
        db = client[Config.DB_NAME]
        if db.users.find_one({'email': data.email}, {'_id': 1}):
            print('An account with that email already exists.')
            return 1

        db.users.insert_one({
            'name': data.name,
            'email': data.email,
            'password_hash': hash_password(data.password),
            'role': 'admin',
            'is_active': True,
            'created_at': datetime.now(timezone.utc),
        })
    finally:
        client.close()

    print(f'Admin created: {data.email}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
