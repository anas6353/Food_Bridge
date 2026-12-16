from flask import Flask, jsonify, render_template
from pymongo.errors import PyMongoError

from config import Config
from db_setup import init_db
from errors import api_error, register_error_handlers, register_security_headers
from extensions import get_db, init_extensions
from routes import register_blueprints


def create_app(config_class=Config):
    app = Flask(__name__)
    app.config.from_object(config_class)
    _validate_config(app)

    init_extensions(app)
    register_error_handlers(app)
    register_security_headers(app)
    register_blueprints(app)

    @app.get('/')
    def home():
        return render_template('app.html')

    @app.get('/login')
    def login_page():
        return render_template('login.html')

    @app.get('/signup')
    def signup_page():
        return render_template('signup.html')

    @app.get('/profile')
    def profile_page():
        return render_template('profile.html')

    @app.get('/health')
    def health():
        if not app.extensions.get('db_ready') or not app.extensions.get('indexes_ready'):
            return api_error('DATABASE_UNAVAILABLE', 'Database is unavailable.', 503)

        try:
            get_db().client.admin.command('ping')
        except PyMongoError:
            app.logger.exception('Health check database ping failed')
            return api_error('DATABASE_UNAVAILABLE', 'Database is unavailable.', 503)

        return jsonify({
            'status': 'ok',
            'database': 'ok',
            'indexes': 'ok',
            'transactions_supported': bool(app.extensions.get('transactions_supported')),
        })

    with app.app_context():
        init_db(app)

    return app


def _validate_config(app):
    if not app.config.get('MONGO_URI'):
        raise RuntimeError(
            'MONGO_URI is required. Set it in .env before starting FoodBridge.'
        )

    secret = (app.config.get('JWT_SECRET') or '').strip()
    if not secret:
        raise RuntimeError(
            'JWT_SECRET is required. Set a long random JWT_SECRET in .env before starting FoodBridge.'
        )
    if secret == 'replace-with-a-long-random-secret':
        raise RuntimeError(
            'JWT_SECRET is still the example placeholder. Set a long random JWT_SECRET in .env.'
        )


app = create_app()


if __name__ == '__main__':
    app.run(host=app.config['HOST'], port=app.config['PORT'], debug=app.config['DEBUG'])
