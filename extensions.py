from flask_caching import Cache
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from pymongo import MongoClient
from pymongo.database import Database


db: Database | None = None
mongo_client: MongoClient | None = None
limiter = Limiter(key_func=get_remote_address, headers_enabled=True)
cache = Cache()


def init_extensions(app):
    global db, mongo_client

    mongo_client = MongoClient(
        app.config['MONGO_URI'],
        appname='FoodBridge',
        serverSelectionTimeoutMS=app.config['MONGO_SERVER_SELECTION_TIMEOUT_MS'],
        connect=False,
    )
    db = mongo_client[app.config['DB_NAME']]

    app.extensions['mongo_client'] = mongo_client
    app.extensions['db'] = db

    limiter.init_app(app)
    cache.init_app(app)


def get_db() -> Database:
    if db is None:
        raise RuntimeError('Database extension has not been initialized')
    return db
