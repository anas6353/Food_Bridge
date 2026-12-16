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
DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'
AI_FAILURE_MESSAGES = {
    'AI key missing': 'AI key missing. Add GEMINI_API_KEY or GEMINI_KEY to .env and restart the app.',
    'AI model not found': 'AI model not found. Set GEMINI_MODEL to a supported Gemini model.',
    'AI quota exceeded': 'AI quota exceeded. Please try again later or check your Gemini plan.',
    'AI request timed out': 'AI request timed out. Please try again.',
    'AI service error': 'AI service error. Please try again shortly.',
}


class AiError(Exception):
    def __init__(self, category):
        super().__init__(category)
        self.category = category


def _rate_limit_key():
    user = getattr(g, 'current_user', None)
    if user is not None and user.get('_id') is not None:
        return 'user:' + str(user['_id'])
    return get_remote_address()


def _model_candidates():
    configured = (current_app.config.get('GEMINI_MODEL') or '').strip()
    candidates = []
    for model_name in (configured, DEFAULT_GEMINI_MODEL):
        if model_name and model_name not in candidates:
            candidates.append(model_name)
    return candidates


def _response_text(response):
    try:
        text = response.text
    except Exception:
        text = None
    if isinstance(text, str) and text.strip():
        return text.strip()

    chunks = []
    try:
        candidates = response.candidates or []
    except Exception:
        candidates = []
    for candidate in candidates:
        try:
            parts = candidate.content.parts or []
        except Exception:
            parts = []
        for part in parts:
            part_text = getattr(part, 'text', None)
            if isinstance(part_text, str) and part_text.strip():
                chunks.append(part_text.strip())
    return '\n'.join(chunks).strip()


def _generate_once(model_name, prompt):
    model = genai.GenerativeModel(model_name)
    response = model.generate_content(
        prompt,
        request_options={'timeout': 15},
    )
    text = _response_text(response)
    if not text:
        raise RuntimeError('Gemini returned no usable text, possibly because the response was blocked or empty.')
    return text


def _classify_ai_error(exc):
    type_name = type(exc).__name__.lower()
    message = str(exc).lower()
    detail = type_name + ' ' + message
    if any(token in detail for token in ('not found', '404', 'not supported', 'unsupported', 'does not support', 'not available')):
        return 'AI model not found'
    if any(token in detail for token in ('quota', 'resource_exhausted', 'resource exhausted', '429', 'rate limit')):
        return 'AI quota exceeded'
    if any(token in detail for token in ('deadline', 'timeout', 'timed out')):
        return 'AI request timed out'
    if any(token in detail for token in ('api key', 'api_key', 'unauthenticated', 'permission denied', 'permissiondenied', 'invalid authentication', '401', '403', 'forbidden')):
        return 'AI key missing'
    return 'AI service error'


def _generate_text(prompt):
    key = current_app.config.get('GEMINI_KEY')
    if not key:
        raise AiError('AI key missing')

    genai.configure(api_key=key)
    models = _model_candidates()
    last_error = None
    for index, model_name in enumerate(models):
        try:
            return _generate_once(model_name, prompt)
        except Exception as exc:
            category = _classify_ai_error(exc)
            if index == 0 and len(models) > 1 and category == 'AI model not found':
                current_app.logger.exception(
                    'Configured Gemini model %s failed; trying %s',
                    model_name,
                    models[1],
                )
                last_error = exc
                continue
            raise AiError(category) from exc

    if last_error is not None:
        raise AiError(_classify_ai_error(last_error)) from last_error
    raise AiError('AI service error')


def _log_ai_failure(action, exc):
    cause = getattr(exc, '__cause__', None) or exc
    detail = str(cause)
    key = current_app.config.get('GEMINI_KEY')
    if key:
        detail = detail.replace(key, '[redacted]')
    current_app.logger.exception(
        'Gemini %s failed: %s: %s',
        action,
        type(cause).__name__,
        detail,
    )


def _ai_failure(category='AI service error'):
    return api_error(
        'AI_UNAVAILABLE',
        AI_FAILURE_MESSAGES.get(category, AI_FAILURE_MESSAGES['AI service error']),
        503,
    )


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
    except AiError as exc:
        _log_ai_failure('describe', exc)
        return _ai_failure(exc.category)
    except Exception as exc:
        _log_ai_failure('describe', exc)
        return _ai_failure('AI service error')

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
    except AiError as exc:
        _log_ai_failure('price', exc)
        return _ai_failure(exc.category)
    except Exception as exc:
        _log_ai_failure('price', exc)
        return _ai_failure('AI service error')

    match = re.search(r'\d[\d,]*', text)
    suggested = int(match.group().replace(',', '')) if match else None
    if suggested is not None and suggested <= 0:
        suggested = None
    return jsonify({'price': suggested})
