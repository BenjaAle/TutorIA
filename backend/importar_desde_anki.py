r"""
Script único e idempotente para importar tus cartas existentes desde Anki Desktop
(mazos Ingles_IA y Portugues_IA) hacia TutorIA (Neon PostgreSQL + Cloudinary).

Características:
- Soporta tanto el modelo nuevo (TutorIA_Vocabulario) como el modelo clásico (Basic).
- NO sube imágenes a Cloudinary (deja imagen_url="" e imagen_buscada=False para que TutorIA
  busque automáticamente URLs de Pexels bajo demanda al estudiar cada carta → 0 MB en Cloudinary).
- Extrae los audios MP3 desde Anki (retrieveMediaFile) y los sube a Cloudinary en paralelo
  con caché reanudable en %TEMP%.
- Conserva tu progreso de repaso de Anki (nuevas vs maduras, estabilidad e intervalos FSRS).
- Idempotente por anki_note_id: puedes detener y volver a correr sin duplicar cartas.

Uso desde la raíz del proyecto (con Anki Desktop abierto en tu PC):
  1) Vista previa sin escribir nada:
     .\backend\venv\Scripts\python.exe backend\importar_desde_anki.py --dry-run

  2) Importación real a Neon PostgreSQL:
     $env:DATABASE_URL="postgresql://TU_CADENA_DE_NEON"
     .\backend\venv\Scripts\python.exe backend\importar_desde_anki.py
"""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from html import unescape
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import threading
import time
import urllib.request

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from dotenv import load_dotenv
import cloudinary
import cloudinary.uploader
from fsrs import Card, State

load_dotenv(BACKEND_DIR / ".env")

ANKI_LOCAL_URL = "http://127.0.0.1:8765"
CACHE_PATH = Path(tempfile.gettempdir()) / "tutoria_anki_import_audio_cache.json"
MAX_WORKERS = 8

CATEGORIAS_VALIDAS = [
    "Vocabulario",
    "Phrasal Verbs",
    "Falsos Amigos",
    "Verbos Irregulares",
    "Gramatica y Teoria",
    "Expresiones Nativas",
    "Colocaciones",
    "Speaking",
    "Otros",
]


def normalizar_database_url(raw: str) -> str:
    url = (raw or "").strip().strip("'").strip('"')
    if url.startswith("DATABASE_URL="):
        url = url[len("DATABASE_URL=") :].strip().strip("'").strip('"')
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg2://", 1)
    elif url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg2://", 1)
    elif url.startswith("postgresql+psycopg://"):
        url = url.replace("postgresql+psycopg://", "postgresql+psycopg2://", 1)
    return url


def invoke_anki_local(action: str, api_key: str = "", timeout: int = 30, **params):
    payload = {"action": action, "version": 6, "params": params}
    if api_key and action != "requestPermission":
        payload["key"] = api_key
    req = urllib.request.Request(
        ANKI_LOCAL_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.load(resp)
    if data.get("error") is not None:
        raise RuntimeError(f"AnkiConnect error ({action}): {data['error']}")
    return data.get("result")


def html_a_texto(html_str: str) -> str:
    if not html_str:
        return ""
    s = re.sub(r"<br\s*/?>", "\n", html_str, flags=re.IGNORECASE)
    s = re.sub(r"</(?:div|p|li)>", "\n", s, flags=re.IGNORECASE)
    s = re.sub(r"<[^>]+>", "", s)
    s = unescape(s)
    s = re.sub(r"\[sound:[^\]]+\]", "", s)
    lineas = [ln.strip() for ln in s.splitlines()]
    return "\n".join(ln for ln in lineas if ln).strip()


def extraer_sounds(html_str: str) -> list[str]:
    return re.findall(r"\[sound:([^\]]+)\]", html_str or "")


def extraer_cefr(texto: str, tags: list[str]) -> str:
    for t in tags or []:
        m = re.match(r"^cefr_(a1|a2|b1|b2|c1|c2)$", t.strip().lower())
        if m:
            return m.group(1).upper()
    m2 = re.search(r"\b(A1|A2|B1|B2|C1|C2)\b", texto or "")
    return m2.group(1).upper() if m2 else "B1"


def normalizar_categoria(raw: str) -> str:
    limpia = (raw or "").strip().replace("_", " ")
    for cat in CATEGORIAS_VALIDAS:
        if limpia.lower() == cat.lower():
            return cat
    return "Vocabulario"


def detectar_categoria(deck_name: str, tags: list[str]) -> str:
    if "::" in (deck_name or ""):
        sub = deck_name.split("::", 1)[1].split("::")[0].strip()
        for cat in CATEGORIAS_VALIDAS:
            if sub.lower() == cat.lower():
                return cat
    for t in tags or []:
        if t.lower().startswith("cat_"):
            return normalizar_categoria(t[4:])
    return "Vocabulario"


def limpiar_frente_y_extraer_ipa(raw_frente: str, raw_ipa: str = "") -> tuple[str, str, str]:
    """Devuelve (frente_limpio, ipa_limpio, nota_pv_extraida)."""
    texto = html_a_texto(raw_frente)
    ipa_directo = html_a_texto(raw_ipa).strip("() ").strip()

    ipa_matches = re.findall(r"\(\s*(/[^)]+/)\s*\)", texto)
    ipa_inline = " ".join(m.strip() for m in ipa_matches).strip()
    texto = re.sub(r"\s*\(\s*/[^)]+/\s*\)", "", texto).strip()

    etiquetas_pv: list[str] = []

    def _cap(m: re.Match) -> str:
        et = m.group(1).strip()
        if et.lower() not in [e.lower() for e in etiquetas_pv]:
            etiquetas_pv.append(et)
        return ""

    texto = re.sub(
        r"\s*\(\s*(Separable|Inseparable|Sin objeto|No separable)\s*\)",
        _cap,
        texto,
        flags=re.IGNORECASE,
    ).strip()
    texto = re.sub(r"\s{2,}", " ", texto)

    ipa_final = ipa_directo or ipa_inline
    nota_pv = f"Phrasal verb ({', '.join(etiquetas_pv)})." if etiquetas_pv else ""
    return texto, ipa_final, nota_pv


def parsear_ejemplos_html(ejemplos_html: str) -> list[dict]:
    """Extrae lista estructurada de ejemplos [{en, es, ipa, sound_file}] desde el HTML de TutorIA."""
    if not ejemplos_html or not ejemplos_html.strip():
        return []

    ejemplos: list[dict] = []

    # Caso 1: Bloques modernos estilo Telegram spoiler (<span class='ia-sp-txt'...>)
    bloques_spoiler = re.split(r"(?=<div style='margin: 12px 0;)", ejemplos_html)
    bloques_spoiler = [b for b in bloques_spoiler if "ia-sp-txt" in b]
    if bloques_spoiler:
        for b in bloques_spoiler:
            m_en = re.search(r"class=['\"]ia-sp-txt['\"][^>]*>(.*?)</span>", b, re.DOTALL)
            m_es = re.search(r"<i>(.*?)</i>", b, re.DOTALL)
            m_ipa = re.search(r"class=['\"]ia-ipa-txt['\"][^>]*>(.*?)</div>", b, re.DOTALL)
            sounds = extraer_sounds(b)
            en_txt = html_a_texto(m_en.group(1)) if m_en else ""
            es_txt = html_a_texto(m_es.group(1)) if m_es else ""
            ipa_txt = html_a_texto(m_ipa.group(1)) if m_ipa else ""
            if en_txt:
                ejemplos.append(
                    {
                        "en": en_txt,
                        "es": es_txt,
                        "ipa": ipa_txt,
                        "sound_file": sounds[0] if sounds else "",
                    }
                )
        if ejemplos:
            return ejemplos

    # Caso 2: Formato clásico separado por <br><br>
    partes = re.split(r"(?:<br\s*/?>\s*){2,}", ejemplos_html, flags=re.IGNORECASE)
    for parte in partes:
        if not parte.strip():
            continue
        sounds = extraer_sounds(parte)
        m_es = re.search(r"<i>(.*?)</i>", parte, re.DOTALL | re.IGNORECASE)
        es_txt = html_a_texto(m_es.group(1)) if m_es else ""
        sin_es = re.sub(r"<i>.*?</i>", "", parte, flags=re.DOTALL | re.IGNORECASE)
        sin_listen = re.sub(r"🔊\s*<b>Listen:</b>.*", "", sin_es, flags=re.DOTALL | re.IGNORECASE)
        sin_ipa = re.sub(r"<div[^>]*ia-ipa-txt[^>]*>.*?</div>", "", sin_listen, flags=re.DOTALL)
        m_ipa = re.search(r"class=['\"]ia-ipa-txt['\"][^>]*>(.*?)</div>", parte, re.DOTALL)
        ipa_txt = html_a_texto(m_ipa.group(1)) if m_ipa else ""
        en_txt = html_a_texto(sin_ipa)
        en_txt = re.sub(r"🗣️\s*IPA", "", en_txt).strip()
        if en_txt:
            ejemplos.append(
                {
                    "en": en_txt,
                    "es": es_txt,
                    "ipa": ipa_txt,
                    "sound_file": sounds[0] if sounds else "",
                }
            )
    return ejemplos


def parsear_nota_anki(note: dict, deck_name: str, idioma: str) -> dict | None:
    model_name = str(note.get("modelName", ""))
    fields = note.get("fields", {})
    tags = note.get("tags", []) or []

    def fval(name: str) -> str:
        entry = fields.get(name)
        if isinstance(entry, dict):
            return str(entry.get("value", "") or "")
        return ""

    categoria = detectar_categoria(deck_name, tags)

    if "Palabra" in fields and "Significado" in fields:
        # Modelo TutorIA_Vocabulario
        frente, ipa, nota_pv = limpiar_frente_y_extraer_ipa(fval("Palabra"), fval("IPA"))
        reverso = html_a_texto(fval("Significado"))
        sounds_frente = extraer_sounds(fval("AudioPalabra"))
        ejemplos = parsear_ejemplos_html(fval("Ejemplos"))
        nota_uso = html_a_texto(fval("NotaUso"))
        nota_uso = re.sub(r"^💡\s*Nota de uso\s*/\s*Matices:\s*", "", nota_uso).strip()
        if nota_pv and nota_pv.lower() not in nota_uso.lower():
            nota_uso = f"{nota_pv} {nota_uso}".strip()
        nivel_cefr = extraer_cefr(fval("NivelCEFR"), tags)
        incluir_escritura = bool(fval("ActivarEscritura").strip())
        palabra_escritura = html_a_texto(fval("PalabraEscritura")) or frente
    else:
        # Modelo clásico Basic (Front / Back)
        front_raw = fval("Front")
        back_raw = fval("Back")
        sounds_frente = extraer_sounds(front_raw)
        frente, ipa, nota_pv = limpiar_frente_y_extraer_ipa(front_raw)
        nivel_cefr = extraer_cefr(back_raw, tags)

        # Extraer Nota de uso si existe
        nota_uso = ""
        m_nota = re.search(
            r"<div[^>]*border-left:[^>]*>(.*?)</div>",
            back_raw,
            flags=re.DOTALL | re.IGNORECASE,
        )
        if m_nota:
            nota_uso = html_a_texto(m_nota.group(1))
            nota_uso = re.sub(r"^💡\s*Nota de uso\s*/\s*Matices:\s*", "", nota_uso).strip()
            back_sin_nota = back_raw.replace(m_nota.group(0), "")
        else:
            back_sin_nota = back_raw

        if nota_pv and nota_pv.lower() not in nota_uso.lower():
            nota_uso = f"{nota_pv} {nota_uso}".strip()

        # Quitar imagen <img> y badge CEFR del Back
        back_limpio = re.sub(r"<img[^>]*>", "", back_sin_nota, flags=re.IGNORECASE)
        back_limpio = re.sub(
            r"<div[^>]*>\s*<span[^>]*>(?:A1|A2|B1|B2|C1|C2)[^<]*</span>\s*</div>",
            "",
            back_limpio,
            flags=re.IGNORECASE | re.DOTALL,
        )

        # Separar significado (antes del primer bloque de ejemplo o <br><br>) de los ejemplos
        idx_spoiler = back_limpio.find("<div style='margin: 12px 0;")
        if idx_spoiler != -1:
            reverso = html_a_texto(back_limpio[:idx_spoiler])
            ejemplos = parsear_ejemplos_html(back_limpio[idx_spoiler:])
        else:
            partes = re.split(r"(?:<br\s*/?>\s*){2,}", back_limpio, maxsplit=1, flags=re.IGNORECASE)
            reverso = html_a_texto(partes[0]) if partes else ""
            ejemplos = parsear_ejemplos_html(partes[1]) if len(partes) > 1 else []

        incluir_escritura = False
        palabra_escritura = frente

    if not frente:
        return None

    return {
        "anki_note_id": int(note["noteId"]),
        "idioma": idioma,
        "categoria": categoria,
        "frente": frente,
        "ipa": ipa,
        "reverso": reverso or "(Sin definición)",
        "ejemplos": ejemplos,
        "nota_uso": nota_uso,
        "nivel_cefr": nivel_cefr,
        "termino_imagen": re.sub(r"\(.*?\)", "", frente).strip() or frente,
        "sound_frente": sounds_frente[0] if sounds_frente else "",
        "incluir_escritura": incluir_escritura,
        "palabra_escritura": palabra_escritura,
        "cards": note.get("cards", []) or [],
        "model_name": model_name,
    }


def construir_estado_fsrs_desde_anki(
    anki_card: dict | None,
    es_due_hoy: bool,
    ahora_utc: datetime,
) -> tuple[str, str, str | None, int, int, str]:
    """
    Traduce el progreso de una tarjeta de Anki (type, ivl, reps, lapses, mod)
    a un estado FSRS inicial coherente (estado, due_at, ultimo_repaso, reps, lapses, fsrs_json).
    """
    ahora_iso = ahora_utc.isoformat()
    if not anki_card or int(anki_card.get("reps", 0) or 0) == 0:
        c = Card()
        return "new", ahora_iso, None, 0, 0, c.to_json()

    reps = int(anki_card.get("reps", 0) or 0)
    lapses = int(anki_card.get("lapses", 0) or 0)
    ivl = int(anki_card.get("interval", 0) or 0)  # en días si > 0
    mod_ts = int(anki_card.get("mod", 0) or 0)

    last_rev = (
        datetime.fromtimestamp(mod_ts, tz=timezone.utc)
        if mod_ts > 0
        else ahora_utc - timedelta(days=1)
    )
    if last_rev > ahora_utc:
        last_rev = ahora_utc - timedelta(hours=1)

    if es_due_hoy or ivl <= 0:
        due_dt = ahora_utc
    else:
        due_estimado = last_rev + timedelta(days=ivl)
        if due_estimado <= ahora_utc:
            due_dt = ahora_utc + timedelta(days=max(1, min(ivl, 7)))
        else:
            due_dt = due_estimado

    stability = max(1.0, float(ivl)) if ivl > 0 else 1.5
    difficulty = min(9.5, max(2.5, 5.0 + (lapses * 0.4)))

    fsrs_card = Card(
        state=State.Review if ivl >= 1 else State.Learning,
        step=None if ivl >= 1 else 0,
        stability=stability,
        difficulty=difficulty,
        due=due_dt,
        last_review=last_rev,
    )
    estado_str = "review" if ivl >= 1 else "learning"
    return estado_str, due_dt.isoformat(), last_rev.isoformat(), reps, lapses, fsrs_card.to_json()


def cargar_cache_audio() -> dict[str, str]:
    if CACHE_PATH.exists():
        try:
            return json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def guardar_cache_audio(cache: dict[str, str]) -> None:
    CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")


def subir_media_anki_a_cloudinary(filename: str, api_key: str) -> tuple[str, str]:
    b64 = invoke_anki_local("retrieveMediaFile", api_key=api_key, timeout=20, filename=filename)
    if not b64:
        return filename, ""

    raw_bytes = base64.b64decode(b64)
    if not raw_bytes:
        return filename, ""

    stem = re.sub(r"[^A-Za-z0-9_-]", "_", Path(filename).stem)[:80]
    ext = Path(filename).suffix or ".mp3"

    fd, tmp_path = tempfile.mkstemp(suffix=ext)
    os.close(fd)
    try:
        with open(tmp_path, "wb") as f:
            f.write(raw_bytes)
        for intento in range(1, 4):
            try:
                res = cloudinary.uploader.upload(
                    tmp_path,
                    resource_type="video",
                    folder="tutoria/flashcards/anki_import",
                    public_id=stem,
                    overwrite=True,
                )
                url = str(res.get("secure_url", "")).strip()
                if url:
                    return filename, url
            except Exception:
                if intento == 3:
                    raise
                time.sleep(1.5 * intento)
        return filename, ""
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Importa flashcards desde Anki Desktop (Ingles_IA / Portugues_IA) a TutorIA."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Solo inspecciona y muestra estadísticas sin subir audios ni escribir en la BD.",
    )
    parser.add_argument(
        "--sin-audios",
        action="store_true",
        help="Importa solo texto/progreso sin subir los MP3 a Cloudinary.",
    )
    args = parser.parse_args()

    api_key = os.getenv("ANKI_CONNECT_API_KEY", "").strip()
    try:
        ver = invoke_anki_local("version", api_key=api_key, timeout=5)
        print(f"✅ Conectado a AnkiConnect local (versión {ver}).")
    except Exception as e:
        print(f"❌ No se pudo conectar a AnkiConnect en {ANKI_LOCAL_URL}: {e}")
        print("Asegúrate de tener Anki Desktop abierto y ANKI_CONNECT_API_KEY en backend/.env.")
        sys.exit(1)

    mazos_config = [
        ("Ingles_IA", "en"),
        ("Portugues_IA", "pt"),
    ]

    # Obtener tarjetas vencidas hoy para mapear correctamente due_at
    due_card_ids: set[int] = set(
        invoke_anki_local("findCards", api_key=api_key, query="is:due") or []
    )

    notas_parseadas: list[dict] = []
    cards_info_por_id: dict[int, dict] = {}

    for mazo_raiz, idioma in mazos_config:
        note_ids = invoke_anki_local(
            "findNotes", api_key=api_key, query=f'deck:"{mazo_raiz}"'
        ) or []
        print(f"📚 Mazo '{mazo_raiz}' ({idioma.upper()}): {len(note_ids)} notas encontradas.")
        if not note_ids:
            continue

        # Leer notesInfo y cardsInfo en lotes de 200
        for i in range(0, len(note_ids), 200):
            lote_ids = note_ids[i : i + 200]
            notes_info = invoke_anki_local("notesInfo", api_key=api_key, notes=lote_ids) or []

            card_ids_lote = []
            for n in notes_info:
                card_ids_lote.extend(n.get("cards", []) or [])

            if card_ids_lote:
                c_infos = invoke_anki_local("cardsInfo", api_key=api_key, cards=card_ids_lote) or []
                for ci in c_infos:
                    cards_info_por_id[int(ci["cardId"])] = ci

            for n in notes_info:
                c_ids = n.get("cards", []) or []
                deck_name = mazo_raiz
                if c_ids and int(c_ids[0]) in cards_info_por_id:
                    deck_name = cards_info_por_id[int(c_ids[0])].get("deckName", mazo_raiz)
                parsed = parsear_nota_anki(n, deck_name, idioma)
                if parsed:
                    notas_parseadas.append(parsed)

    # Resumen previo
    por_cat: dict[str, int] = {}
    audios_unicos: set[str] = set()
    for np in notas_parseadas:
        k = f"{np['idioma'].upper()} :: {np['categoria']}"
        por_cat[k] = por_cat.get(k, 0) + 1
        if np["sound_frente"]:
            audios_unicos.add(np["sound_frente"])
        for ej in np["ejemplos"]:
            if ej.get("sound_file"):
                audios_unicos.add(ej["sound_file"])

    print(f"\nTotal notas válidas parseadas: {len(notas_parseadas)}")
    print(f"Total archivos de audio MP3 referenciados: {len(audios_unicos)}")
    print("Imágenes: 0 MB en Cloudinary (se buscarán bajo demanda en Pexels al estudiar).")
    print("\nDesglose por idioma y categoría:")
    for k, v in sorted(por_cat.items()):
        print(f"  - {k}: {v}")

    if notas_parseadas:
        muestra = notas_parseadas[0]
        print("\nEjemplo de nota parseada:")
        print(f"  Frente: {muestra['frente']} | IPA: {muestra['ipa']} | CEFR: {muestra['nivel_cefr']}")
        print(f"  Reverso: {muestra['reverso'][:100]}")
        print(f"  Ejemplos: {len(muestra['ejemplos'])} | Audio frente: {muestra['sound_frente']}")

    if args.dry_run:
        print("\n[DRY-RUN] Fin de la vista previa. No se modificó ninguna base de datos ni Cloudinary.")
        return

    # Configurar BD destino (Neon PostgreSQL o SQLite local)
    raw_db_url = os.getenv("DATABASE_URL", "").strip()
    if not raw_db_url:
        raw_db_url = input(
            "\nPega tu DATABASE_URL de Neon (o Enter para SQLite local): "
        ).strip()
    if raw_db_url:
        os.environ["DATABASE_URL"] = normalizar_database_url(raw_db_url)
        print("Destino BD: PostgreSQL (Neon / Producción)")
    else:
        print("Destino BD: SQLite local (backend/tutor.db)")

    correo_default = os.getenv("ANKI_CONNECT_OWNER_EMAIL", "").strip().lower()
    if correo_default:
        user_id = (
            input(f"Correo del usuario en TutorIA (Enter = {correo_default}): ")
            .strip()
            .lower()
            or correo_default
        )
    else:
        user_id = input("Correo del usuario en TutorIA: ").strip().lower()

    if not user_id:
        print("ERROR: Debes indicar un correo.")
        sys.exit(1)

    from database import Base, SessionLocal, engine
    from db_models import Flashcard, FlashcardEstado
    from sqlalchemy import select

    Base.metadata.create_all(bind=engine)

    # Verificar cuáles notas ya fueron importadas previamente
    db = SessionLocal()
    try:
        existentes = set(
            db.scalars(
                select(Flashcard.anki_note_id).where(
                    Flashcard.user_id == user_id,
                    Flashcard.anki_note_id.is_not(None),
                )
            ).all()
        )
    finally:
        db.close()

    pendientes = [n for n in notas_parseadas if n["anki_note_id"] not in existentes]
    print(
        f"\nNotas ya presentes en BD: {len(notas_parseadas) - len(pendientes)} | "
        f"Por importar ahora: {len(pendientes)}"
    )
    if not pendientes:
        print("✅ Todas las notas ya estaban importadas.")
        return

    # Subir audios MP3 a Cloudinary (con caché reanudable)
    mapa_audios = cargar_cache_audio()
    if not args.sin_audios:
        cloud_name = os.getenv("CLOUD_NAME", "").strip()
        cloud_key = os.getenv("CLOUD_API_KEY", "").strip()
        cloud_secret = os.getenv("CLOUD_API_SECRET", "").strip()
        if not cloud_name or not cloud_key or not cloud_secret:
            raise RuntimeError("Faltan CLOUD_NAME, CLOUD_API_KEY o CLOUD_API_SECRET en backend/.env")
        cloudinary.config(
            cloud_name=cloud_name,
            api_key=cloud_key,
            api_secret=cloud_secret,
            secure=True,
        )

        audios_necesarios = set()
        for n in pendientes:
            if n["sound_frente"]:
                audios_necesarios.add(n["sound_frente"])
            for ej in n["ejemplos"]:
                if ej.get("sound_file"):
                    audios_necesarios.add(ej["sound_file"])

        audios_por_subir = [a for a in sorted(audios_necesarios) if a not in mapa_audios]
        print(
            f"\n[1/2] Audios MP3 pendientes de subir a Cloudinary: {len(audios_por_subir)} "
            f"(ya en caché: {len(audios_necesarios) - len(audios_por_subir)})"
        )

        if audios_por_subir:
            lock = threading.Lock()
            completados = 0
            fallos = 0
            inicio = time.time()
            try:
                with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
                    futuros = {
                        executor.submit(subir_media_anki_a_cloudinary, fn, api_key): fn
                        for fn in audios_por_subir
                    }
                    for fut in as_completed(futuros):
                        fn = futuros[fut]
                        try:
                            k, url = fut.result()
                            with lock:
                                if url:
                                    mapa_audios[k] = url
                                else:
                                    fallos += 1
                                completados += 1
                                if completados % 50 == 0 or completados == len(audios_por_subir):
                                    guardar_cache_audio(mapa_audios)
                                    print(
                                        f"  -> [{completados}/{len(audios_por_subir)}] "
                                        f"({time.time() - inicio:.1f}s, fallos={fallos})"
                                    )
                        except Exception:
                            with lock:
                                fallos += 1
                                completados += 1
            finally:
                guardar_cache_audio(mapa_audios)

    # Insertar notas + estados FSRS en PostgreSQL / SQLite
    print(f"\n[2/2] Insertando {len(pendientes)} flashcards y sus estados FSRS en la BD...")
    ahora_utc = datetime.now(timezone.utc)
    ahora_iso = ahora_utc.isoformat()

    db = SessionLocal()
    insertadas = 0
    try:
        for idx, n in enumerate(pendientes, start=1):
            ejemplos_finales = [
                {
                    "en": ej["en"],
                    "es": ej["es"],
                    "ipa": ej.get("ipa", ""),
                    "palabra_oculta": "",
                    "audio_url": mapa_audios.get(ej.get("sound_file", ""), ""),
                }
                for ej in n["ejemplos"]
            ]

            fc = Flashcard(
                user_id=user_id,
                idioma=n["idioma"],
                categoria=n["categoria"],
                frente=n["frente"],
                ipa=n["ipa"],
                reverso=n["reverso"],
                ejemplos_json=json.dumps(ejemplos_finales, ensure_ascii=False),
                nota_uso=n["nota_uso"],
                nivel_cefr=n["nivel_cefr"],
                termino_imagen=n["termino_imagen"],
                imagen_url="",
                sin_imagen=False,
                imagen_buscada=False,  # Búsqueda lazy en Pexels al estudiar
                audio_frente_url=mapa_audios.get(n["sound_frente"], ""),
                ocultar_ejemplos=True,
                incluir_escritura=n["incluir_escritura"],
                palabra_escritura=n["palabra_escritura"],
                anki_note_id=n["anki_note_id"],
                creada_en=ahora_iso,
            )
            db.add(fc)
            db.flush()

            # Mapear tarjetas Anki (card 0 = reconocimiento, card 1 = escritura si existe)
            c_ids = [int(cid) for cid in n["cards"]]
            card_rec_info = cards_info_por_id.get(c_ids[0]) if len(c_ids) >= 1 else None
            es_due_rec = (c_ids[0] in due_card_ids) if len(c_ids) >= 1 else True
            est_r, due_r, ult_r, reps_r, lap_r, fsrs_r = construir_estado_fsrs_desde_anki(
                card_rec_info, es_due_rec, ahora_utc
            )

            db.add(
                FlashcardEstado(
                    flashcard_id=fc.id,
                    user_id=user_id,
                    idioma=n["idioma"],
                    tipo_tarjeta="reconocimiento",
                    estado=est_r,
                    due_at=due_r,
                    ultimo_repaso=ult_r,
                    reps=reps_r,
                    lapses=lap_r,
                    fsrs_json=fsrs_r,
                )
            )

            if n["incluir_escritura"]:
                card_esc_info = cards_info_por_id.get(c_ids[1]) if len(c_ids) >= 2 else None
                es_due_esc = (c_ids[1] in due_card_ids) if len(c_ids) >= 2 else True
                est_e, due_e, ult_e, reps_e, lap_e, fsrs_e = construir_estado_fsrs_desde_anki(
                    card_esc_info, es_due_esc, ahora_utc
                )
                db.add(
                    FlashcardEstado(
                        flashcard_id=fc.id,
                        user_id=user_id,
                        idioma=n["idioma"],
                        tipo_tarjeta="escritura",
                        estado=est_e,
                        due_at=due_e,
                        ultimo_repaso=ult_e,
                        reps=reps_e,
                        lapses=lap_e,
                        fsrs_json=fsrs_e,
                    )
                )

            insertadas += 1
            if insertadas % 100 == 0:
                db.commit()
                print(f"  -> {insertadas}/{len(pendientes)} cartas guardadas...")

        db.commit()
        print(f"\n✅ Importación completada: {insertadas} flashcards cargadas en TutorIA.")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
