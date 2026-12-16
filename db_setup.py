from pymongo.errors import PyMongoError
#Indexes

def create_indexes(db):
    # Fast login/lookup and database-enforced uniqueness for accounts.
    db.users.create_index('email', unique=True)

    # Required for $geoNear / geospatial filtering of listings.
    db.listings.create_index([('location', '2dsphere')])

    # MongoDB removes listings once expires_at is reached.
    db.listings.create_index('expires_at', expireAfterSeconds=0)

    # Supports a buyer's recent-orders listing without scanning.
    db.orders.create_index([('buyer_id', 1), ('created_at', -1)])
#Transactions

def detect_transaction_support(client):
    hello = client.admin.command('hello')
    return bool(hello.get('setName') or hello.get('msg') == 'isdbgrid')


def init_db(app):
    db = app.extensions['db']
    app.extensions['db_ready'] = False
    app.extensions['indexes_ready'] = False
    app.extensions['transactions_supported'] = False

    try:
        db.client.admin.command('ping')
        app.extensions['db_ready'] = True
    except PyMongoError:
        app.logger.exception('MongoDB is unavailable at startup')
        return False

    try:
        create_indexes(db)
        app.extensions['indexes_ready'] = True
    except PyMongoError:
        app.logger.exception('Could not create MongoDB indexes at startup')
        return False

    try:
        app.extensions['transactions_supported'] = detect_transaction_support(db.client)
    except PyMongoError:
        app.logger.exception('Could not detect MongoDB transaction support')

    return True
