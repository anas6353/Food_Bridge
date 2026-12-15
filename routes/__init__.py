from .admin import admin_bp
from .ai import ai_bp
from .auth import auth_bp
from .listings import listings_bp
from .orders import orders_bp


BLUEPRINTS = (auth_bp, listings_bp, orders_bp, admin_bp, ai_bp)


def register_blueprints(app):
    for blueprint in BLUEPRINTS:
        app.register_blueprint(blueprint)
