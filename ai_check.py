import os
from pathlib import Path

from dotenv import load_dotenv


BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / '.env')

import google.generativeai as genai

from config import Config


def safe_reply(response):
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


def safe_exception_message(exc, key):
    message = str(exc)
    if key:
        message = message.replace(key, '[redacted]')
    return message


key = Config.GEMINI_KEY
configured_model = Config.GEMINI_MODEL

print('GEMINI_API_KEY present:', bool(os.getenv('GEMINI_API_KEY')))
print('GEMINI_KEY present:', bool(os.getenv('GEMINI_KEY')))
print('key length:', len(key))
print('key first 4:', key[:4] if key else '(missing)')
print('configured model:', configured_model)
print('google-generativeai version:', getattr(genai, '__version__', 'unknown'))

if not key:
    print('ERROR: No Gemini key found. Set GEMINI_API_KEY or GEMINI_KEY in .env.')
    raise SystemExit(2)

genai.configure(api_key=key)

valid_models = []
try:
    models = list(genai.list_models(
        page_size=1000,
        request_options={'timeout': 15},
    ))
    for model in models:
        methods = getattr(model, 'supported_generation_methods', None) or []
        if 'generateContent' in methods:
            valid_models.append(getattr(model, 'name', '').removeprefix('models/'))
    print('models supporting generateContent:', len(valid_models))
    if valid_models:
        print('valid model examples:', ', '.join(valid_models[:5]))
except Exception as exc:
    print('LIST MODELS EXCEPTION:', type(exc).__name__)
    print('LIST MODELS MESSAGE:', safe_exception_message(exc, key))

configured_base = configured_model.removeprefix('models/')
if valid_models and configured_base not in valid_models:
    print('WARNING: configured model not listed for generateContent.')
    print('Use one of these model names:', ', '.join(valid_models[:3]))

try:
    model = genai.GenerativeModel(configured_base)
    response = model.generate_content(
        'Say OK',
        request_options={'timeout': 15},
    )
    reply = safe_reply(response)
    if reply:
        print('REPLY:', reply)
    else:
        print('REPLY EMPTY: response was blocked or returned no usable text.')
except Exception as exc:
    print('GENERATE EXCEPTION:', type(exc).__name__)
    print('GENERATE MESSAGE:', safe_exception_message(exc, key))
    raise SystemExit(1)
