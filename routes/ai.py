import re

import google.generativeai as genai
from flask import Blueprint, current_app, g, jsonify, request
from flask_limiter.util import get_remote_address
from pydantic import ValidationError

from errors import api_error, validation_error
from extensions import limiter
from schemas import AiPriceRequest, AiTitleInput
from utils.auth import login_required


ai_bp = Blueprint('ai', __name__, url_prefix='/api/ai')


def _rate_limit_key():
    if hasattr(g, 'current_user'):
        return 'user:' + str(g.current_user['_id'])
    return get_remote_address()


def _generate_text(prompt):
    key = current_app.config.get('GEMINI_KEY')
    model_name = current_app.config.get('GEMINI_MODEL')
    if not key or not model_name:
        raise RuntimeError('AI is not configured')

    genai.configure(api_key=key)
    model = genai.GenerativeModel(model_name)
    response = model.generate_content(
        prompt,
        request_options={'timeout': 15},
    )
    text = (getattr(response, 'text', None) or '').strip()
    if not text:
        raise RuntimeError('AI returned an empty response')
    return text


def _ai_failure():
    return api_error('AI_UNAVAILABLE', 'AI service is unavailable.', 503)


@ai_bp.post('/describe')
@login_required
@limiter.limit('10 per minute', key_func=_rate_limit_key)
def describe():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return api_error('BAD_REQUEST', 'JSON body required.', 400)

    try:
        data = AiTitleInput(**payload)
    except ValidationError as exc:
        return validation_error(exc, 422)

    prompt = (
        'Write a concise two-line description for a surplus food listing. '
        f'Title: {data.title}. Then write one short storage or food-safety tip. '
        'Return exactly three lines with no labels, numbering, or extra text.'
    )
    try:
        text = _generate_text(prompt)
    except Exception as exc:
        current_app.logger.warning('Gemini describe failed: %s', type(exc).__name__)
        return _ai_failure()

    lines = [line.strip() for line in text.splitlines() if line.strip()]
    description = '\n'.join(lines[:2]) if lines else text
    tip = lines[2] if len(lines) > 2 else 'Store safely and keep hot food hot until pickup.'
    return jsonify({'description': description, 'tip': tip})


@ai_bp.post('/price')
@login_required
@limiter.limit('10 per minute', key_func=_rate_limit_key)
def price():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return api_error('BAD_REQUEST', 'JSON body required.', 400)

    try:
        data = AiPriceRequest(**payload)
    except ValidationError as exc:
        return validation_error(exc, 422)

    prompt = (
        f'Suggest a fair resale price in PKR for surplus food. Title: {data.title}. '
        f'with quantity {data.qty}. Return only the numeric price, with no currency '
        'symbol or other text. If unsure, return 0.'
    )
    try:
        text = _generate_text(prompt)
    except Exception as exc:
        current_app.logger.warning('Gemini price failed: %s', type(exc).__name__)
        return _ai_failure()

    match = re.search(r'\d+', text.replace(',', ''))
    suggested = int(match.group()) if match else None
    if suggested is not None and suggested <= 0:
        suggested = None
    return jsonify({'price': suggested})
