from typing import Dict, Any
# pyrefly: ignore [missing-import]
from fastapi import Header, Query, Request

LANGUAGES: Dict[str, Dict[str, Any]] = {
    "en": {
        "codigo": "en",
        "locale": "en-US",
        "nombre": "Inglés",
        "nombre_nativo": "English",
        "nombre_completo": "Inglés",
        "pais": "Estados Unidos / Reino Unido",
        "bandera": "🇬🇧",
        "tts_voz": "en-US-AvaNeural",
        "tts_voz_alternativa": "en-US-JennyNeural",
        "mazo_anki": "Ingles_IA",
        "etiqueta": "EN",
        "tutor_prompt": "You are a friendly, encouraging native English tutor from the United States...",
    },
    "pt": {
        "codigo": "pt",
        "locale": "pt-BR",
        "nombre": "Portugués",
        "nombre_nativo": "Português do Brasil",
        "nombre_completo": "Portugués de Brasil",
        "pais": "Brasil",
        "bandera": "🇧🇷",
        "tts_voz": "pt-BR-FranciscaNeural",
        "tts_voz_alternativa": "pt-BR-AntonioNeural",
        "mazo_anki": "Portugues_IA",
        "etiqueta": "PT",
        "tutor_prompt": "Você é um professor nativo de português do Brasil simpático, amigável e encorajador...",
    },
}

DEFAULT_LANGUAGE = "en"


def get_language_config(lang_code: str | None = None) -> Dict[str, Any]:
    if not lang_code:
        return LANGUAGES[DEFAULT_LANGUAGE]
    code = lang_code.strip().lower()
    if code.startswith("pt"):
        return LANGUAGES["pt"]
    return LANGUAGES.get(code, LANGUAGES[DEFAULT_LANGUAGE])


def get_current_language(
    request: Request,
    x_learning_language: str | None = Header(default=None),
    idioma: str | None = Query(default=None),
) -> str:
    # 1. Prioridad: parámetro de query ?idioma= o query_params de la request
    query_lang = idioma or request.query_params.get("idioma")
    if query_lang:
        c = str(query_lang).strip().lower()
        if c.startswith("pt"):
            return "pt"
        if c.startswith("en"):
            return "en"

    # 2. Cabecera HTTP X-Learning-Language (inspeccionando parámetro inyectado y request.headers de forma case-insensitive)
    raw_header = (
        x_learning_language
        or request.headers.get("x-learning-language")
        or request.headers.get("x_learning_language")
        or request.headers.get("X-Learning-Language")
    )
    if raw_header:
        c = str(raw_header).strip().lower()
        if c.startswith("pt"):
            return "pt"
        if c.startswith("en"):
            return "en"

    return DEFAULT_LANGUAGE
