import asyncio
from datetime import datetime, timedelta, timezone
import json
import re
import requests

# pyrefly: ignore [missing-import]
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
# pyrefly: ignore [missing-import]
from fsrs import Card, Rating, Scheduler, State
# pyrefly: ignore [missing-import]
from google.genai import types
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from config import (
    GEMINI_MODEL,
    api_key_pexels,
    client,
    eliminar_carpeta_cloudinary,
    generar_y_subir_audio_cloudinary,
    get_current_user,
)
from database import get_db
from db_models import Flashcard, FlashcardEstado
from languages import get_current_language
from models import (
    ActualizarFlashcardRequest,
    EvaluacionSpeakingFlashcard,
    GuardarFlashcardsRequest,
    RegistrarRepasoFlashcardRequest,
)
from routers.anki import (
    _guardar_progreso_db,
    _normalizar_categoria_anki,
    separar_palabra_e_ipa,
)

router = APIRouter(prefix="/api/flashcards", tags=["Flashcards"])

_scheduler = Scheduler()


def _ahora_utc() -> datetime:
    return datetime.now(timezone.utc)


def _iso_utc(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat()


def _cargar_fsrs_card(fsrs_json: str | None) -> Card:
    if fsrs_json and fsrs_json.strip() and fsrs_json.strip() != "{}":
        try:
            return Card.from_json(fsrs_json)
        except Exception:
            pass
    return Card()


def _estado_nombre(card: Card, reps: int) -> str:
    if reps == 0 and card.last_review is None:
        return "new"
    if card.state == State.Learning:
        return "learning"
    if card.state == State.Review:
        return "review"
    if card.state == State.Relearning:
        return "relearning"
    return "learning"


def _formatear_intervalo(delta_segundos: float) -> str:
    if delta_segundos < 90:
        return "1 min"
    if delta_segundos < 3600:
        return f"{max(1, round(delta_segundos / 60))} min"
    if delta_segundos < 86400:
        return f"{max(1, round(delta_segundos / 3600))} h"
    dias = delta_segundos / 86400.0
    if dias < 30:
        d = max(1, round(dias))
        return f"{d} d"
    if dias < 365:
        meses = round(dias / 30.0, 1)
        texto = f"{meses:g}"
        return f"{texto} m"
    anios = round(dias / 365.0, 1)
    texto = f"{anios:g}"
    return f"{texto} a"


def _calcular_preview_intervalos(
    fsrs_json: str | None, ahora: datetime
) -> dict[str, str]:
    previews: dict[str, str] = {}
    for rating_val in (1, 2, 3, 4):
        card_copia = _cargar_fsrs_card(fsrs_json)
        updated, _ = _scheduler.review_card(
            card_copia, Rating(rating_val), review_datetime=ahora
        )
        delta = max(0.0, (updated.due - ahora).total_seconds())
        previews[str(rating_val)] = _formatear_intervalo(delta)
    return previews


def _buscar_url_pexels_sync(termino: str) -> tuple[str, bool]:
    """
    Busca una foto en Pexels y retorna (url_medium, completado_sin_rate_limit).
    Si hubo rate-limit (429) o error de red, devuelve ("", False) para reintentar más adelante.
    """
    query = (termino or "").strip()
    if not query or not api_key_pexels:
        return "", True
    try:
        url = (
            f"https://api.pexels.com/v1/search"
            f"?query={requests.utils.quote(query)}&per_page=1"
        )
        resp = requests.get(
            url,
            headers={"Authorization": api_key_pexels},
            timeout=5,
        )
        if resp.status_code == 429:
            return "", False
        if resp.status_code == 200:
            photos = resp.json().get("photos", [])
            if photos:
                return str(photos[0]["src"].get("medium", "")).strip(), True
            return "", True
        return "", False
    except Exception:
        return "", False


def _texto_limpio_audio(texto: str) -> str:
    limpio = (
        re.sub(r"\(.*?\)", "", str(texto or ""))
        .replace("**", "")
        .replace("*", "")
        .replace("[", "")
        .replace("]", "")
        .strip()
    )
    if "____" in limpio:
        return ""
    return limpio


def _condicion_idioma(col, idioma: str):
    return or_(col == "en", col.is_(None)) if idioma == "en" else (col == idioma)


def _serializar_item_sesion(
    estado_db: FlashcardEstado, fc: Flashcard, ahora: datetime
) -> dict:
    return {
        "estado_id": estado_db.id,
        "flashcard_id": fc.id,
        "tipo_tarjeta": estado_db.tipo_tarjeta,
        "estado": estado_db.estado,
        "reps": estado_db.reps or 0,
        "lapses": estado_db.lapses or 0,
        "due_at": estado_db.due_at,
        "ultimo_repaso": estado_db.ultimo_repaso,
        "preview_intervalos": _calcular_preview_intervalos(estado_db.fsrs_json, ahora),
        "flashcard": fc.to_dict(),
    }


@router.post("/guardar")
async def guardar_flashcards(
    req: GuardarFlashcardsRequest,
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    """Guarda una o más cartas propuestas en Neon PostgreSQL + audios MP3 en Cloudinary + estado inicial FSRS."""
    if not req.cartas:
        return {"error": "No se enviaron cartas para guardar."}

    ahora = _ahora_utc()
    ahora_iso = _iso_utc(ahora)
    cloze_inserts: list[dict] = []
    guardadas: list[dict] = []

    try:
        for i, carta in enumerate(req.cartas):
            carta_idioma = str(carta.get("idioma") or idioma or "en").strip().lower()
            if carta_idioma not in ("en", "pt"):
                carta_idioma = "en"

            texto_frente_raw = str(carta.get("frente", "")).strip()
            palabra_visible, ipa_legacy, palabra_escritura_default = (
                separar_palabra_e_ipa(texto_frente_raw)
            )
            ipa_final = (
                str(carta.get("ipa", "")).strip().strip("() ").strip() or ipa_legacy
            )
            reverso = str(carta.get("reverso", "")).strip()
            nota_uso = str(carta.get("observacion", "") or carta.get("nota_uso", "")).strip()
            categoria = _normalizar_categoria_anki(
                carta.get("categoria", "Vocabulario")
            )
            nivel_cefr = str(carta.get("nivel_cefr", "B1")).strip().upper()
            if nivel_cefr not in ("A1", "A2", "B1", "B2", "C1", "C2"):
                nivel_cefr = "B1"

            palabra_escritura_final = (
                str(carta.get("palabra_escritura", "")).strip()
                or palabra_escritura_default
            )
            incluir_escritura = bool(carta.get("incluir_escritura", False)) and bool(
                palabra_escritura_final
            )
            ocultar_ejemplos = bool(
                carta.get("ocultar_ejemplos", req.ocultar_ejemplos)
            )

            # Imagen (solo URL de Pexels — 0 MB en Cloudinary)
            sin_imagen = bool(carta.get("sin_imagen", False))
            termino_imagen = str(carta.get("termino_imagen", "")).strip()
            imagen_url = str(carta.get("url_imagen", "") or carta.get("imagen_url", "")).strip()
            imagen_buscada = bool(imagen_url) or sin_imagen

            if not sin_imagen and not imagen_url and termino_imagen:
                url_pexels, buscada_ok = await asyncio.to_thread(
                    _buscar_url_pexels_sync, termino_imagen
                )
                if url_pexels:
                    imagen_url = url_pexels
                    imagen_buscada = True
                elif not req.forzar_sin_imagen and buscada_ok:
                    return {
                        "error": "IMAGEN_FALLIDA",
                        "codigo": "IMAGEN_FALLIDA",
                        "mensaje": f"No se pudo encontrar una imagen para '{termino_imagen}'.",
                        "carta_index": i,
                        "termino_imagen": termino_imagen,
                        "palabra": palabra_visible,
                    }
                elif buscada_ok:
                    imagen_buscada = True

            # Normalizar lista de ejemplos
            ejemplos_raw = carta.get("ejemplos")
            ejemplos_limpios: list[dict] = []
            if isinstance(ejemplos_raw, list) and len(ejemplos_raw) > 0:
                for ex in ejemplos_raw:
                    if not isinstance(ex, dict):
                        continue
                    en_val = str(ex.get("en", "")).replace("[", "").replace("]", "").strip()
                    es_val = str(ex.get("es", "")).replace("[", "").replace("]", "").strip()
                    ipa_val = str(ex.get("ipa", "")).strip()
                    p_oculta = (
                        str(ex.get("palabra_oculta", ""))
                        .replace("[", "")
                        .replace("]", "")
                        .strip()
                    )
                    if en_val:
                        ejemplos_limpios.append(
                            {
                                "en": en_val,
                                "es": es_val,
                                "ipa": ipa_val,
                                "palabra_oculta": p_oculta,
                                "audio_url": str(ex.get("audio_url", "")).strip(),
                            }
                        )
            else:
                texto_ej = str(carta.get("ejemplo_ingles", "")).strip()
                trad_ej = str(carta.get("ejemplo_espanol", "")).strip()
                oraciones_en = [o.strip() for o in texto_ej.split("|") if o.strip()]
                oraciones_es = [o.strip() for o in trad_ej.split("|") if o.strip()]
                for j, o_en in enumerate(oraciones_en):
                    o_es = oraciones_es[j] if j < len(oraciones_es) else ""
                    ejemplos_limpios.append(
                        {
                            "en": o_en.replace("[", "").replace("]", "").strip(),
                            "es": o_es.replace("[", "").replace("]", "").strip(),
                            "ipa": "",
                            "palabra_oculta": "",
                            "audio_url": "",
                        }
                    )

            # 1. Insertar Flashcard primero para tener ID definitivo para Cloudinary
            nueva_fc = Flashcard(
                user_id=user_id,
                idioma=carta_idioma,
                categoria=categoria,
                frente=palabra_visible,
                ipa=ipa_final,
                reverso=reverso,
                ejemplos_json="[]",
                nota_uso=nota_uso,
                nivel_cefr=nivel_cefr,
                termino_imagen=termino_imagen or palabra_visible,
                imagen_url="" if sin_imagen else imagen_url,
                sin_imagen=sin_imagen,
                imagen_buscada=imagen_buscada,
                audio_frente_url="",
                ocultar_ejemplos=ocultar_ejemplos,
                incluir_escritura=incluir_escritura,
                palabra_escritura=palabra_escritura_final,
                creada_en=ahora_iso,
            )
            db.add(nueva_fc)
            db.flush()

            # 2. Generar audios MP3 con Edge-TTS y subirlos en paralelo a Cloudinary
            carpeta = f"tutoria/flashcards/card_{nueva_fc.id}"
            texto_audio_frente = _texto_limpio_audio(palabra_visible)

            tareas: list = []
            etiquetas: list[tuple[str, int]] = []

            if texto_audio_frente:
                tareas.append(
                    generar_y_subir_audio_cloudinary(
                        texto_audio_frente,
                        folder=carpeta,
                        public_id="frente",
                        idioma=carta_idioma,
                    )
                )
                etiquetas.append(("frente", -1))

            for j, ej in enumerate(ejemplos_limpios):
                if ej.get("audio_url"):
                    continue
                txt_ej = _texto_limpio_audio(ej["en"])
                if txt_ej:
                    tareas.append(
                        generar_y_subir_audio_cloudinary(
                            txt_ej,
                            folder=carpeta,
                            public_id=f"ej_{j}",
                            idioma=carta_idioma,
                        )
                    )
                    etiquetas.append(("ejemplo", j))

            if tareas:
                resultados = await asyncio.gather(*tareas, return_exceptions=True)
                for (tipo_tag, idx_ej), res in zip(etiquetas, resultados):
                    if isinstance(res, Exception) or not res:
                        continue
                    if tipo_tag == "frente":
                        nueva_fc.audio_frente_url = str(res)
                    elif tipo_tag == "ejemplo" and 0 <= idx_ej < len(ejemplos_limpios):
                        ejemplos_limpios[idx_ej]["audio_url"] = str(res)

            nueva_fc.ejemplos_json = json.dumps(ejemplos_limpios, ensure_ascii=False)

            # 3. Crear estados FSRS iniciales (Reconocimiento + Escritura si aplica)
            card_rec = Card()
            db.add(
                FlashcardEstado(
                    flashcard_id=nueva_fc.id,
                    user_id=user_id,
                    idioma=carta_idioma,
                    tipo_tarjeta="reconocimiento",
                    estado="new",
                    due_at=ahora_iso,
                    ultimo_repaso=None,
                    reps=0,
                    lapses=0,
                    fsrs_json=card_rec.to_json(),
                )
            )

            if incluir_escritura:
                card_esc = Card()
                db.add(
                    FlashcardEstado(
                        flashcard_id=nueva_fc.id,
                        user_id=user_id,
                        idioma=carta_idioma,
                        tipo_tarjeta="escritura",
                        estado="new",
                        due_at=ahora_iso,
                        ultimo_repaso=None,
                        reps=0,
                        lapses=0,
                        fsrs_json=card_esc.to_json(),
                    )
                )

            # 4. Recopilar ejercicios Cloze marcados
            ejemplos_cloze = carta.get("ejemplos_cloze", [])
            for j, ej in enumerate(ejemplos_limpios):
                incluir_ej = False
                if isinstance(ejemplos_cloze, list) and j < len(ejemplos_cloze):
                    incluir_ej = bool(ejemplos_cloze[j])
                elif "incluir_cloze" in carta:
                    incluir_ej = bool(carta.get("incluir_cloze", False))
                if incluir_ej:
                    cloze_inserts.append(
                        {
                            "ingles": ej["en"],
                            "espanol": ej["es"],
                            "chat_id": req.chat_id,
                            "origen": "anki",
                            "palabra_oculta": ej.get("palabra_oculta", ""),
                            "idioma": carta_idioma,
                            "ipa": ej.get("ipa", ""),
                        }
                    )

            guardadas.append(nueva_fc.to_dict())

        # Marcar mensajes como extraídos y guardar Cloze en la misma transacción
        _guardar_progreso_db(db, req.chat_id, user_id, cloze_inserts)

        return {
            "ok": True,
            "guardadas": len(guardadas),
            "flashcards": guardadas,
        }
    except Exception as e:
        db.rollback()
        return {"error": f"Error guardando flashcards: {str(e)}"}


@router.get("/resumen")
def obtener_resumen_flashcards(
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    """Devuelve contadores globales y por categoría estilo pantalla de mazos de Anki."""
    ahora_iso = _iso_utc(_ahora_utc())

    stmt_fc = select(Flashcard).where(
        Flashcard.user_id == user_id,
        _condicion_idioma(Flashcard.idioma, idioma),
    )
    flashcards = list(db.scalars(stmt_fc).all())
    fc_por_id = {fc.id: fc for fc in flashcards}

    stmt_est = select(FlashcardEstado).where(
        FlashcardEstado.user_id == user_id,
        _condicion_idioma(FlashcardEstado.idioma, idioma),
    )
    estados = list(db.scalars(stmt_est).all())

    resumen_cat: dict[str, dict] = {}
    for fc in flashcards:
        cat = fc.categoria or "Vocabulario"
        if cat not in resumen_cat:
            resumen_cat[cat] = {
                "categoria": cat,
                "total_notas": 0,
                "pendientes_hoy": 0,
                "nuevas": 0,
                "aprendiendo": 0,
                "repaso": 0,
            }
        resumen_cat[cat]["total_notas"] += 1

    total_nuevas = 0
    total_aprendiendo = 0
    total_repaso = 0

    # Contar tarjetas vencidas respetando bury siblings (si ambas hermanas vencen hoy, cuenta 1 en pendientes)
    vistos_hoy_por_fc: set[int] = set()
    # Priorizar reconocimiento antes que escritura para el conteo diario
    estados.sort(key=lambda e: 0 if e.tipo_tarjeta == "reconocimiento" else 1)

    for est in estados:
        fc = fc_por_id.get(est.flashcard_id)
        if not fc:
            continue
        es_pendiente = (est.due_at is None) or (est.due_at <= ahora_iso)
        if not es_pendiente:
            continue
        if est.flashcard_id in vistos_hoy_por_fc:
            continue
        vistos_hoy_por_fc.add(est.flashcard_id)

        cat_entry = resumen_cat[fc.categoria or "Vocabulario"]
        cat_entry["pendientes_hoy"] += 1

        if est.estado == "new":
            cat_entry["nuevas"] += 1
            total_nuevas += 1
        elif est.estado in ("learning", "relearning"):
            cat_entry["aprendiendo"] += 1
            total_aprendiendo += 1
        else:
            cat_entry["repaso"] += 1
            total_repaso += 1

    categorias_ordenadas = sorted(
        resumen_cat.values(),
        key=lambda c: (-c["pendientes_hoy"], -c["total_notas"], c["categoria"]),
    )

    return {
        "idioma": idioma,
        "total_notas": len(flashcards),
        "pendientes_hoy": total_nuevas + total_aprendiendo + total_repaso,
        "nuevas": total_nuevas,
        "aprendiendo": total_aprendiendo,
        "repaso": total_repaso,
        "categorias": categorias_ordenadas,
    }


@router.get("/sesion")
async def obtener_sesion_estudio(
    categoria: str = "",
    limite: int = 30,
    nuevas_max: int = 20,
    incluir_todas: bool = False,
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    """
    Devuelve la cola priorizada de estudio (learning/relearning -> review -> new),
    aplicando bury siblings y búsqueda lazy de imágenes Pexels para cartas importadas sin foto.
    """
    ahora = _ahora_utc()
    ahora_iso = _iso_utc(ahora)
    limite_seguro = max(1, min(limite, 100))
    nuevas_seguro = max(0, min(nuevas_max, limite_seguro))

    stmt_fc = select(Flashcard).where(
        Flashcard.user_id == user_id,
        _condicion_idioma(Flashcard.idioma, idioma),
    )
    if categoria and categoria.strip() and categoria.strip().lower() != "todas":
        stmt_fc = stmt_fc.where(Flashcard.categoria == categoria.strip())

    flashcards = list(db.scalars(stmt_fc).all())
    if not flashcards:
        return {"items": [], "pendientes_totales": 0}

    fc_por_id = {fc.id: fc for fc in flashcards}
    stmt_est = select(FlashcardEstado).where(
        FlashcardEstado.user_id == user_id,
        FlashcardEstado.flashcard_id.in_(list(fc_por_id.keys())),
    )
    estados = list(db.scalars(stmt_est).all())

    # Filtrar vencidas (salvo modo práctica libre incluir_todas=True)
    candidatos = []
    for est in estados:
        if incluir_todas or est.due_at is None or est.due_at <= ahora_iso:
            candidatos.append(est)

    # Prioridad: 0) learning/relearning vencidas, 1) review vencidas más antiguas, 2) nuevas
    def _prioridad(est: FlashcardEstado):
        if est.estado in ("learning", "relearning"):
            return (0, est.due_at or "", 0 if est.tipo_tarjeta == "reconocimiento" else 1, est.id)
        if est.estado == "review":
            return (1, est.due_at or "", 0 if est.tipo_tarjeta == "reconocimiento" else 1, est.id)
        return (2, str(est.flashcard_id), 0 if est.tipo_tarjeta == "reconocimiento" else 1, est.id)

    candidatos.sort(key=_prioridad)

    # Evitar tarjetas hermanas en la misma sesión y respetar límite de nuevas
    seleccionados: list[FlashcardEstado] = []
    fc_en_sesion: set[int] = set()
    nuevas_contadas = 0

    for est in candidatos:
        if est.flashcard_id in fc_en_sesion:
            continue
        if est.estado == "new":
            if nuevas_contadas >= nuevas_seguro:
                continue
            nuevas_contadas += 1
        fc_en_sesion.add(est.flashcard_id)
        seleccionados.append(est)
        if len(seleccionados) >= limite_seguro:
            break

    # Búsqueda LAZY de imágenes Pexels (máximo 8 por carga para ser rápido y respetar 200 req/h)
    para_buscar_img: list[Flashcard] = []
    for est in seleccionados:
        fc = fc_por_id[est.flashcard_id]
        if not fc.imagen_url and not fc.sin_imagen and not fc.imagen_buscada:
            para_buscar_img.append(fc)
            if len(para_buscar_img) >= 8:
                break

    if para_buscar_img and api_key_pexels:
        tareas_img = [
            asyncio.to_thread(
                _buscar_url_pexels_sync,
                (fc.termino_imagen or _texto_limpio_audio(fc.frente)),
            )
            for fc in para_buscar_img
        ]
        resultados_img = await asyncio.gather(*tareas_img, return_exceptions=True)
        hubo_cambios = False
        for fc, res in zip(para_buscar_img, resultados_img):
            if isinstance(res, Exception):
                continue
            url_encontrada, buscada_ok = res
            if url_encontrada:
                fc.imagen_url = url_encontrada
                fc.imagen_buscada = True
                hubo_cambios = True
            elif buscada_ok:
                fc.imagen_buscada = True
                hubo_cambios = True
        if hubo_cambios:
            db.commit()

    items = [
        _serializar_item_sesion(est, fc_por_id[est.flashcard_id], ahora)
        for est in seleccionados
    ]

    return {
        "items": items,
        "pendientes_totales": len(candidatos),
    }


@router.post("/estado/{estado_id}/repasar")
def registrar_repaso_flashcard(
    estado_id: int,
    req: RegistrarRepasoFlashcardRequest,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Registra una calificación FSRS (1=Otra vez, 2=Difícil, 3=Bien, 4=Fácil) y aplica bury siblings."""
    estado_db = db.scalar(
        select(FlashcardEstado).where(
            FlashcardEstado.id == estado_id,
            FlashcardEstado.user_id == user_id,
        )
    )
    if not estado_db:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Estado de flashcard no encontrado",
        )

    ahora = _ahora_utc()
    ahora_iso = _iso_utc(ahora)
    prev_estado = estado_db.estado

    card = _cargar_fsrs_card(estado_db.fsrs_json)
    card_actualizada, _ = _scheduler.review_card(
        card, Rating(req.rating), review_datetime=ahora
    )

    nuevos_reps = (estado_db.reps or 0) + 1
    nuevos_lapses = estado_db.lapses or 0
    if req.rating == 1 and prev_estado == "review":
        nuevos_lapses += 1

    estado_db.fsrs_json = card_actualizada.to_json()
    estado_db.estado = _estado_nombre(card_actualizada, nuevos_reps)
    estado_db.due_at = _iso_utc(card_actualizada.due)
    estado_db.ultimo_repaso = ahora_iso
    estado_db.reps = nuevos_reps
    estado_db.lapses = nuevos_lapses

    # Bury siblings: si la tarjeta hermana (reconocimiento <-> escritura) vencía hoy, posponerla a mañana
    hermana_pospuesta = False
    if req.bury_siblings:
        hermanas = list(
            db.scalars(
                select(FlashcardEstado).where(
                    FlashcardEstado.flashcard_id == estado_db.flashcard_id,
                    FlashcardEstado.id != estado_db.id,
                    FlashcardEstado.user_id == user_id,
                )
            ).all()
        )
        manana_utc = (ahora + timedelta(days=1)).replace(
            hour=4, minute=0, second=0, microsecond=0
        )
        manana_iso = _iso_utc(manana_utc)
        for h in hermanas:
            if h.due_at is None or h.due_at <= ahora_iso:
                h.due_at = manana_iso
                hermana_pospuesta = True

    db.commit()

    delta_segundos = max(0.0, (card_actualizada.due - ahora).total_seconds())
    # Si el próximo repaso es en <= 25 minutos (ej. "Otra vez" o paso corto de aprendizaje), re-encolar en sesión
    reencolar_en_sesion = delta_segundos <= 25 * 60

    return {
        "ok": True,
        "estado_id": estado_db.id,
        "estado": estado_db.estado,
        "due_at": estado_db.due_at,
        "intervalo_texto": _formatear_intervalo(delta_segundos),
        "reencolar_en_sesion": reencolar_en_sesion,
        "hermana_pospuesta": hermana_pospuesta,
        "reps": estado_db.reps,
        "lapses": estado_db.lapses,
        "preview_intervalos": _calcular_preview_intervalos(
            estado_db.fsrs_json, card_actualizada.due
        ),
    }


@router.get("/lista")
def listar_flashcards(
    q: str = "",
    categoria: str = "",
    cefr: str = "",
    offset: int = 0,
    limite: int = 50,
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    """Lista paginada con búsqueda para gestionar y editar la biblioteca de flashcards."""
    stmt = (
        select(Flashcard)
        .where(
            Flashcard.user_id == user_id,
            _condicion_idioma(Flashcard.idioma, idioma),
        )
        .order_by(Flashcard.id.desc())
    )
    if categoria and categoria.strip() and categoria.strip().lower() != "todas":
        stmt = stmt.where(Flashcard.categoria == categoria.strip())
    if cefr and cefr.strip() and cefr.strip().lower() != "todos":
        stmt = stmt.where(Flashcard.nivel_cefr == cefr.strip().upper())

    todas = list(db.scalars(stmt).all())

    termino = (q or "").strip().lower()
    if termino:
        todas = [
            fc
            for fc in todas
            if termino in (fc.frente or "").lower()
            or termino in (fc.reverso or "").lower()
            or termino in (fc.nota_uso or "").lower()
            or termino in (fc.categoria or "").lower()
        ]

    total = len(todas)
    offset_seguro = max(0, offset)
    limite_seguro = max(1, min(limite, 100))
    pagina = todas[offset_seguro : offset_seguro + limite_seguro]

    ids = [fc.id for fc in pagina]
    estados_por_fc: dict[int, list[dict]] = {}
    if ids:
        estados = list(
            db.scalars(
                select(FlashcardEstado).where(FlashcardEstado.flashcard_id.in_(ids))
            ).all()
        )
        for e in estados:
            estados_por_fc.setdefault(e.flashcard_id, []).append(
                {
                    "estado_id": e.id,
                    "tipo_tarjeta": e.tipo_tarjeta,
                    "estado": e.estado,
                    "due_at": e.due_at,
                    "reps": e.reps,
                    "lapses": e.lapses,
                }
            )

    resultado = []
    for fc in pagina:
        d = fc.to_dict()
        d["estados"] = estados_por_fc.get(fc.id, [])
        resultado.append(d)

    return {
        "flashcards": resultado,
        "total": total,
        "has_more": (offset_seguro + limite_seguro) < total,
    }


@router.put("/{flashcard_id}")
async def actualizar_flashcard(
    flashcard_id: int,
    req: ActualizarFlashcardRequest,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Edita una flashcard existente, regenerando solo los audios MP3 modificados y sincronizando tarjeta de escritura."""
    fc = db.scalar(
        select(Flashcard).where(
            Flashcard.id == flashcard_id,
            Flashcard.user_id == user_id,
        )
    )
    if not fc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Flashcard no encontrada",
        )

    carpeta = f"tutoria/flashcards/card_{fc.id}"
    frente_anterior = fc.frente
    ejemplos_anteriores = fc.get_ejemplos()

    if req.frente is not None:
        fc.frente = req.frente.strip()
    if req.ipa is not None:
        fc.ipa = req.ipa.strip().strip("() ").strip()
    if req.reverso is not None:
        fc.reverso = req.reverso.strip()
    if req.nota_uso is not None:
        fc.nota_uso = req.nota_uso.strip()
    if req.categoria is not None:
        fc.categoria = _normalizar_categoria_anki(req.categoria)
    if req.nivel_cefr is not None:
        cefr_val = req.nivel_cefr.strip().upper()
        if cefr_val in ("A1", "A2", "B1", "B2", "C1", "C2"):
            fc.nivel_cefr = cefr_val
    if req.termino_imagen is not None:
        fc.termino_imagen = req.termino_imagen.strip()
    if req.sin_imagen is not None:
        fc.sin_imagen = bool(req.sin_imagen)
        if fc.sin_imagen:
            fc.imagen_url = ""
            fc.imagen_buscada = True
    if req.imagen_url is not None and not fc.sin_imagen:
        fc.imagen_url = req.imagen_url.strip()
        fc.imagen_buscada = bool(fc.imagen_url)
    if req.ocultar_ejemplos is not None:
        fc.ocultar_ejemplos = bool(req.ocultar_ejemplos)
    if req.palabra_escritura is not None:
        fc.palabra_escritura = req.palabra_escritura.strip()

    # Regenerar audio de frente si cambió el texto
    if fc.frente != frente_anterior or (fc.frente and not fc.audio_frente_url):
        txt_audio = _texto_limpio_audio(fc.frente)
        if txt_audio:
            nueva_url = await generar_y_subir_audio_cloudinary(
                txt_audio, folder=carpeta, public_id="frente", idioma=fc.idioma
            )
            if nueva_url:
                fc.audio_frente_url = nueva_url

    # Actualizar ejemplos y regenerar audios solo donde cambió el texto
    if req.ejemplos is not None:
        nuevos_ejemplos: list[dict] = []
        tareas_ej = []
        indices_audio: list[int] = []

        for j, ex in enumerate(req.ejemplos):
            if not isinstance(ex, dict):
                continue
            en_val = str(ex.get("en", "")).replace("[", "").replace("]", "").strip()
            es_val = str(ex.get("es", "")).replace("[", "").replace("]", "").strip()
            ipa_val = str(ex.get("ipa", "")).strip()
            p_oculta = str(ex.get("palabra_oculta", "")).strip()
            if not en_val:
                continue

            audio_prev = str(ex.get("audio_url", "")).strip()
            if not audio_prev and j < len(ejemplos_anteriores):
                if ejemplos_anteriores[j].get("en", "").strip() == en_val:
                    audio_prev = str(ejemplos_anteriores[j].get("audio_url", "")).strip()

            necesita_audio = not audio_prev or (
                j < len(ejemplos_anteriores)
                and ejemplos_anteriores[j].get("en", "").strip() != en_val
            )
            idx_nuevo = len(nuevos_ejemplos)
            nuevos_ejemplos.append(
                {
                    "en": en_val,
                    "es": es_val,
                    "ipa": ipa_val,
                    "palabra_oculta": p_oculta,
                    "audio_url": audio_prev,
                }
            )
            if necesita_audio:
                txt_ej = _texto_limpio_audio(en_val)
                if txt_ej:
                    tareas_ej.append(
                        generar_y_subir_audio_cloudinary(
                            txt_ej,
                            folder=carpeta,
                            public_id=f"ej_{idx_nuevo}",
                            idioma=fc.idioma,
                        )
                    )
                    indices_audio.append(idx_nuevo)

        if tareas_ej:
            res_ej = await asyncio.gather(*tareas_ej, return_exceptions=True)
            for idx_nuevo, res in zip(indices_audio, res_ej):
                if not isinstance(res, Exception) and res:
                    nuevos_ejemplos[idx_nuevo]["audio_url"] = str(res)

        fc.ejemplos_json = json.dumps(nuevos_ejemplos, ensure_ascii=False)

    # Sincronizar tarjeta de escritura si cambió incluir_escritura
    if req.incluir_escritura is not None:
        fc.incluir_escritura = bool(req.incluir_escritura)
        if fc.incluir_escritura and not fc.palabra_escritura:
            fc.palabra_escritura = _texto_limpio_audio(fc.frente)

        estado_esc = db.scalar(
            select(FlashcardEstado).where(
                FlashcardEstado.flashcard_id == fc.id,
                FlashcardEstado.tipo_tarjeta == "escritura",
            )
        )
        if fc.incluir_escritura and not estado_esc:
            db.add(
                FlashcardEstado(
                    flashcard_id=fc.id,
                    user_id=user_id,
                    idioma=fc.idioma,
                    tipo_tarjeta="escritura",
                    estado="new",
                    due_at=_iso_utc(_ahora_utc()),
                    ultimo_repaso=None,
                    reps=0,
                    lapses=0,
                    fsrs_json=Card().to_json(),
                )
            )
        elif not fc.incluir_escritura and estado_esc:
            db.delete(estado_esc)

    db.commit()
    db.refresh(fc)
    return {"ok": True, "flashcard": fc.to_dict()}


@router.delete("/{flashcard_id}")
def eliminar_flashcard(
    flashcard_id: int,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Elimina una flashcard, sus estados FSRS y sus audios MP3 en Cloudinary."""
    fc = db.scalar(
        select(Flashcard).where(
            Flashcard.id == flashcard_id,
            Flashcard.user_id == user_id,
        )
    )
    if not fc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Flashcard no encontrada",
        )

    db.execute(
        delete(FlashcardEstado).where(
            FlashcardEstado.flashcard_id == flashcard_id,
            FlashcardEstado.user_id == user_id,
        )
    )
    db.delete(fc)
    db.commit()

    eliminar_carpeta_cloudinary(f"tutoria/flashcards/card_{flashcard_id}")
    return {"ok": True}


@router.post("/{flashcard_id}/practicar_speaking")
async def practicar_speaking_flashcard(
    flashcard_id: int,
    audio: UploadFile = File(...),
    duracion_segundos: float = Form(0.0),
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Evalúa en vivo (sin guardar en Cloudinary ni BD) una frase o párrafo breve grabado por el usuario
    usando el contexto completo de la flashcard que está estudiando.
    """
    fc = db.scalar(
        select(Flashcard).where(
            Flashcard.id == flashcard_id,
            Flashcard.user_id == user_id,
        )
    )
    if not fc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Flashcard no encontrada",
        )

    audio_bytes = await audio.read()
    if len(audio_bytes) < 500:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El audio grabado es demasiado corto o está vacío. Intenta grabar una frase completa.",
        )

    raw_mime = (audio.content_type or "audio/webm").split(";")[0].strip().lower()
    if raw_mime not in ("audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg", "audio/mp3"):
        raw_mime = "audio/webm"

    ejemplos_texto = "\n".join(
        f"- {ej.get('en', '').strip()} ({ej.get('es', '').strip()})"
        for ej in fc.get_ejemplos()
        if ej.get("en", "").strip()
    ) or "(Sin ejemplos registrados)"

    contexto_carta = (
        f"<carta>\n"
        f"Término objetivo: {fc.frente}\n"
        f"IPA esperado: {fc.ipa or '(no especificado)'}\n"
        f"Categoría: {fc.categoria}\n"
        f"Nivel CEFR: {fc.nivel_cefr}\n"
        f"Significados estudiados:\n{fc.reverso}\n"
        f"Nota de uso / reglas gramaticales:\n{fc.nota_uso or '(sin nota)'}\n"
        f"Ejemplos de la carta:\n{ejemplos_texto}\n"
        f"</carta>"
    )

    if fc.idioma == "pt":
        prompt = f"""
        Você é um tutor rigoroso, honesto e prático de Português do Brasil avaliando uma prática oral rápida de uma flashcard.
        O estudante acabou de gravar uma frase ou parágrafo breve ({duracion_segundos:.1f}s) tentando aplicar ativamente o termo da carta abaixo.

        {contexto_carta}

        INSTRUÇÕES DE AVALIAÇÃO:
        1. Escute o áudio com atenção e transcreva literalmente o que foi dito em "transcription" (sem corrigir silenciosamente).
        2. Verifique se o estudante realmente utilizou o termo objetivo (ou uma conjugação/flexão válida) com o significado, registro e gramática corretos conforme <carta>.
           - Se apenas repetiu literalmente um dos exemplos da carta sem criar algo próprio, mencione isso gentilmente em "uso_termino.comentario" e incentive criar uma frase própria na próxima vez.
           - Se não usou o termo objetivo, marque estado_uso="no_usado" e usado_correctamente=false.
        3. Seja objetivo e realista nas notas (0-100): não infle por cortesia, mas reconheça acertos reais.
        4. Em "version_nativa", reescreva a mesma ideia do estudante como um brasileiro nativo falaria naturalmente, usando o termo objetivo da carta.
        5. Em "pronunciacion_feedback" e "palabras_a_mejorar", avalie especialmente como o estudante pronunciou o termo objetivo (comparando com o IPA esperado) e fonemas críticos do português brasileiro (vogais nasais /ã/, /õ/, 'r' velar, palatalização de t/d). Use IPA pt-BR.
        6. PUENTES LÉXICOS (ESPANHOL -> PORTUGUÊS):
           - Se o estudante usou alguma palavra ou frase curta em espanhol por ter travado ou não lembrar do termo em português:
             * NÃO trate isso como fracasso grave; é uma ponte natural de aprendizagem.
             * Transcreva fielmente tanto o português quanto o espanhol em "transcription".
             * Em "puentes_lexicos", inclua um item para CADA palavra/frase falada em espanhol: "dicho_espanol", "equivalente_ingles" (o equivalente natural em Português do Brasil), "ipa" (pt-BR), "ejemplo" (frase limpa em português sem colchetes), "ejemplo_espanol" e "explicacion" em espanhol.
             * Se não usou palavras em espanhol, retorne "puentes_lexicos": [].
        7. Em "correcciones_gramatica", aponte apenas erros reais (até 4). Se esteve impecável, devolva lista vazia [].
        8. Todo o feedback, explicações e "tip_coach" devem estar em ESPANHOL (idioma materno do estudante).
        """
    else:
        prompt = f"""
        You are an objective, practical, and sharp English speaking tutor evaluating a short active-production practice from a flashcard.
        The student just recorded a sentence or short paragraph ({duracion_segundos:.1f}s) trying to use the target card below.

        {contexto_carta}

        EVALUATION INSTRUCTIONS:
        1. Listen carefully to the audio and transcribe verbatim what the student actually said in "transcription" (do NOT silently fix mistakes).
        2. Evaluate "uso_termino" strictly against the context in <carta>:
           - Did they use the target word/expression (or a valid tense/inflection) with the right meaning, preposition, register, and grammar (e.g., if the card notes it is Separable/Inseparable/No object, verify they respected that)?
           - If they merely read one of the card's existing examples verbatim, still evaluate their pronunciation fairly, but note in "uso_termino.comentario" that it matched a card example and encourage inventing an original sentence next time.
           - If they didn't use the target term at all, set estado_uso="no_usado" and usado_correctamente=false.
        3. Be realistic and honest with scores (0-100): do not inflate scores out of politeness, and reward genuine accuracy and naturalness.
        4. In "version_nativa", rewrite the student's exact intended idea the way a native American English speaker would naturally say it while keeping the target term.
        5. In "pronunciacion_feedback" and "palabras_a_mejorar", pay special attention to how they pronounced the target term compared to its expected General American (en-US) IPA. Use ONLY rhotic General American (en-US) IPA (never British RP).
        6. SPANISH CODE-SWITCHING & LEXICAL BRIDGES ("puentes_lexicos"):
           - If the student used any Spanish word or short phrase because they got stuck or didn't know a word in English (e.g. "I had to cut off the luz..."):
             * DO NOT penalize this harshly as a severe failure; treat it as a valid learning bridge.
             * Transcribe faithfully both the English and Spanish parts in "transcription".
             * In "puentes_lexicos", add one item for EVERY Spanish word/phrase spoken: "dicho_espanol", "equivalente_ingles" (natural native English equivalent), "ipa" (General American en-US rhotic), "ejemplo" (clean English example without brackets), "ejemplo_espanol", and "explicacion" in Spanish.
             * If they spoke purely in English without Spanish, return "puentes_lexicos": [].
        7. In "correcciones_gramatica", list only real grammar/collocation mistakes (up to 4). If flawless, return [].
        8. Write ALL feedback, comments, explanations, and "tip_coach" in clear, concise SPANISH.
        """

    try:
        part_audio = types.Part.from_bytes(data=audio_bytes, mime_type=raw_mime)
        configuracion = types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=EvaluacionSpeakingFlashcard,
            temperature=0.2,
        )
        response = await asyncio.to_thread(
            client.models.generate_content,
            model=GEMINI_MODEL,
            contents=[part_audio, prompt],
            config=configuracion,
        )
        limpio = response.text.replace("```json", "").replace("```", "").strip()
        evaluacion = json.loads(limpio)
        return {"ok": True, "evaluacion": evaluacion}
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error evaluando tu frase con Gemini: {str(e)}",
        )
