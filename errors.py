from bson.errors import InvalidId
from flask import Flask, jsonify
from pydantic import ValidationError
from pymongo.errors import DuplicateKeyError, PyMongoError
from werkzeug.exceptions import HTTPException


def api_error(code, message, status_code):
    response = jsonify({'error': {'code': code, 'message': message}})
    response.status_code = status_code
    return response


def validation_error(exc, status_code=400):
    errors = exc.errors(include_url=False)
    first = errors[0] if errors else {}
    location = '.'.join(str(part) for part in first.get('loc', ()))
    message = first.get('msg', 'Invalid request data.')
    if location:
        message = f'{location}: {message}'
    return api_error('VALIDATION_ERROR', message, status_code)


def register_error_handlers(app: Flask):
    @app.errorhandler(ValidationError)
    def handle_validation_error(exc):
        return validation_error(exc, 400)

    @app.errorhandler(InvalidId)
    def handle_invalid_object_id(exc):
        return api_error('INVALID_ID', 'Invalid identifier.', 400)

    @app.errorhandler(DuplicateKeyError)
    def handle_duplicate_key(exc):
        return api_error('CONFLICT', 'A record with that value already exists.', 409)

    @app.errorhandler(PyMongoError)
    def handle_database_error(exc):
        app.logger.exception('MongoDB request failed')
        return api_error('DATABASE_ERROR', 'A database error occurred.', 503)

    @app.errorhandler(HTTPException)
    def handle_http_error(exc):
        code = (exc.name or 'HTTP_ERROR').upper().replace(' ', '_')
        if exc.code == 429:
            code = 'RATE_LIMITED'
        message = exc.description or 'Request failed.'
        return api_error(code, message, exc.code or 500)

    @app.errorhandler(Exception)
    def handle_unexpected_error(exc):
        app.logger.exception('Unhandled application error')
        return api_error('INTERNAL_ERROR', 'An unexpected error occurred.', 500)


def register_security_headers(app: Flask):
    @app.after_request
    def add_security_headers(response):
        response.headers.setdefault('X-Content-Type-Options', 'nosniff')
        response.headers.setdefault('X-Frame-Options', 'DENY')
        response.headers.setdefault('Referrer-Policy', 'no-referrer')
        response.headers.setdefault(
            'Permissions-Policy',
            'geolocation=(self), camera=(), microphone=()',
        )
        if response.mimetype == 'application/json':
            response.headers.setdefault('Cache-Control', 'no-store')
        return response
