import json
import random
from datetime import datetime, timedelta

# pyrefly: ignore [missing-import]
from fastapi import APIRouter, Depends
from sqlalchemy import select, or_
from sqlalchemy.orm import Session
from google.genai import types

from config import (
    get_current_user,
    client,
    GEMINI_MODEL,
)
from languages import get_current_language
from database import get_db
from db_models import Chat, MensajeDB, OracionCloze
from models import OracionClozePropuesta, RegistrarRepasoClozeRequest

router = APIRouter(prefix="/ejercicios", tags=["Ejercicios"])

INTERVALOS_SRS_DIAS = [1, 3, 7, 15, 30, 60]


def _es_pendiente_hoy(fila: OracionCloze, ahora_iso: str) -> bool:
    if not fila.proximo_repaso:
        return True
    return fila.proximo_repaso <= ahora_iso


@router.get("/cloze")
def obtener_oraciones_cloze(
    origen: str = "anki",
    modo: str = "para_hoy",
    limite: int = 10,
    offset: int = 0,
    q: str = "",
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    try:
        cond_idioma = (
            or_(OracionCloze.idioma == "en", OracionCloze.idioma.is_(None))
            if idioma == "en"
            else (OracionCloze.idioma == idioma)
        )
        stmt = select(OracionCloze).where(
            OracionCloze.user_id == user_id,
            OracionCloze.origen == origen,
            cond_idioma,
        )
        todas = list(db.scalars(stmt).all())

        ahora_iso = datetime.now().isoformat(timespec="seconds")
        total = len(todas)
        pendientes_hoy = [f for f in todas if _es_pendiente_hoy(f, ahora_iso)]
        dificiles = [f for f in todas if (f.fallos or 0) > 0]

        total_para_hoy = len(pendientes_hoy)
        total_dificiles = len(dificiles)

        if not todas:
            return {
                "oraciones": [],
                "total": 0,
                "total_para_hoy": 0,
                "total_dificiles": 0,
                "has_more": False,
            }

        limite_seguro = max(1, min(limite, 100)) if limite > 0 else 10
        offset_seguro = max(0, offset)
        has_more = False

        if modo == "para_hoy":
            # Prioridad: 1) difíciles pendientes (fallos > 0 y nivel 0), 2) vencidos más antiguos, 3) nuevos (más recientes primero)
            def clave_prioridad(f: OracionCloze):
                fallos = f.fallos or 0
                nivel = f.nivel_srs or 0
                if fallos > 0 and nivel == 0:
                    return (0, -fallos, f.proximo_repaso or "", -f.id)
                if f.proximo_repaso:
                    return (1, 0, f.proximo_repaso, -f.id)
                return (2, 0, "", -f.id)

            pendientes_hoy.sort(key=clave_prioridad)
            seleccionadas = pendientes_hoy[:limite_seguro]
        elif modo == "recientes":
            ordenadas = sorted(todas, key=lambda f: f.id, reverse=True)
            seleccionadas = ordenadas[:limite_seguro]
        elif modo == "dificiles":
            dificiles.sort(
                key=lambda f: (-(f.fallos or 0), f.nivel_srs or 0, -f.id)
            )
            seleccionadas = dificiles[:limite_seguro]
        elif modo == "aleatorio":
            mezcladas = list(todas)
            random.shuffle(mezcladas)
            seleccionadas = mezcladas[:limite_seguro]
        elif modo == "todos":
            filtradas = sorted(todas, key=lambda f: f.id, reverse=True)
            termino = (q or "").strip().lower()
            if termino:
                filtradas = [
                    f
                    for f in filtradas
                    if termino in (f.ingles or "").lower()
                    or termino in (f.espanol or "").lower()
                    or termino in (f.palabra_oculta or "").lower()
                ]
            seleccionadas = filtradas[offset_seguro : offset_seguro + limite_seguro]
            has_more = (offset_seguro + len(seleccionadas)) < len(filtradas)
        else:
            ordenadas = sorted(todas, key=lambda f: f.id, reverse=True)
            seleccionadas = ordenadas[:limite_seguro]

        return {
            "oraciones": [f.to_dict() for f in seleccionadas],
            "total": total,
            "total_para_hoy": total_para_hoy,
            "total_dificiles": total_dificiles,
            "has_more": has_more,
        }
    except Exception as e:
        return {"error": f"Error obteniendo oraciones: {str(e)}"}


@router.post("/cloze/{oracion_id}/registrar_repaso")
def registrar_repaso_cloze(
    oracion_id: int,
    payload: RegistrarRepasoClozeRequest,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Registra silenciosamente el resultado de un ejercicio Cloze evaluando pistas, errores y respuesta revelada."""
    try:
        stmt = select(OracionCloze).where(
            OracionCloze.id == oracion_id,
            OracionCloze.user_id == user_id,
        )
        ejercicio = db.scalars(stmt).first()
        if not ejercicio:
            return {"error": "Ejercicio no encontrado"}

        ahora = datetime.now()
        ahora_iso = ahora.isoformat(timespec="seconds")

        pistas = max(0, payload.pistas_usadas)
        total_letras = max(1, payload.total_letras)
        errores = max(0, payload.errores)
        vio_respuesta = bool(payload.vio_respuesta)
        ratio_pistas = pistas / total_letras

        nivel_actual = ejercicio.nivel_srs or 0
        aciertos_actual = ejercicio.aciertos or 0
        fallos_actual = ejercicio.fallos or 0

        necesita_refuerzo = False

        if vio_respuesta or ratio_pistas >= 0.7:
            # Respuesta revelada o casi completada a base de pistas: reiniciar prioridad
            ejercicio.nivel_srs = 0
            ejercicio.fallos = fallos_actual + 1
            ejercicio.proximo_repaso = ahora_iso
            necesita_refuerzo = True
        elif (pistas >= 2 and ratio_pistas > 0.25) or errores >= 2:
            # Dependió de varias pistas o cometió varios fallos: reforzar pronto
            ejercicio.nivel_srs = max(0, nivel_actual - 1)
            ejercicio.fallos = fallos_actual + 1
            ejercicio.proximo_repaso = ahora_iso
            necesita_refuerzo = True
        elif pistas > 0 or errores > 0:
            # Ayuda leve (1 pista para destrabarse o 1 desliz): no sube de nivel, vuelve mañana
            ejercicio.nivel_srs = nivel_actual
            ejercicio.aciertos = aciertos_actual + 1
            ejercicio.proximo_repaso = (ahora + timedelta(days=1)).isoformat(
                timespec="seconds"
            )
            necesita_refuerzo = False
        else:
            # Limpio: 0 pistas y 0 errores -> sube de nivel y se espacia
            nuevo_nivel = min(len(INTERVALOS_SRS_DIAS), nivel_actual + 1)
            dias = INTERVALOS_SRS_DIAS[nuevo_nivel - 1]
            ejercicio.nivel_srs = nuevo_nivel
            ejercicio.aciertos = aciertos_actual + 1
            ejercicio.proximo_repaso = (ahora + timedelta(days=dias)).isoformat(
                timespec="seconds"
            )
            necesita_refuerzo = False

        ejercicio.ultimo_repaso = ahora_iso
        db.commit()

        return {
            "exito": True,
            "necesita_refuerzo": necesita_refuerzo,
        }
    except Exception as e:
        db.rollback()
        return {"error": f"Error registrando repaso: {str(e)}"}


@router.post("/generar_cloze")
def generar_cloze_con_ia(
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    try:
        # Obtener los últimos 20 mensajes del usuario filtrando por chat de este idioma usando ORM puro
        cond_chat_idioma = (
            or_(Chat.idioma == "en", Chat.idioma.is_(None))
            if idioma == "en"
            else (Chat.idioma == idioma)
        )
        stmt_mensajes = (
            select(MensajeDB.rol, MensajeDB.texto)
            .outerjoin(Chat, MensajeDB.chat_id == Chat.id)
            .where(MensajeDB.user_id == user_id, cond_chat_idioma)
            .order_by(MensajeDB.id.desc())
            .limit(20)
        )
        mensajes_raw = db.execute(stmt_mensajes).all()
        historial_bd = reversed(mensajes_raw)

        historial_texto = ""
        for rol, texto in historial_bd:
            quien = "Alumno" if rol == "user" else "Tutor"
            historial_texto += f"{quien}: {texto}\n\n"

        if idioma == "pt":
            instrucciones = """
            Você é um experiente professor de português do Brasil criador de exercícios pedagógicos para um minijogo 'Cloze' (preencher lacunas).
            Analise o histórico recente de conversa do estudante (delimitado por <historial>) para detectar vocabulário chave, expressões idiomáticas ou estruturas gramaticais úteis (preposições, colocações naturais, verbos no pretérito, regência).
            Gere EXATAMENTE 5 frases úteis, práticas e autênticas em português do Brasil.

            REGRA 1 (PADRÃO ESTRITO SEM COLCHETES):
            - Em "ingles": Escreva a frase completa em português do Brasil, limpa, perfeitamente estruturada e 100% natural (o campo se chama 'ingles' por compatibilidade da API).
            - ESTRITAMENTE PROIBIDO usar colchetes [ ], parênteses de ocultar ou sublinhados (____) em "ingles". O texto deve ser português puro.

            REGRA 2 (PALAVRA OCULTA):
            - Em "palabra_oculta": Escreva a palavra exata, colocação ou expressão que se encontra dentro da frase e que o estudante deve preencher.
            - A "palabra_oculta" DEVE existir textualmente dentro da frase "ingles". Nunca use colchetes aqui.

            REGRA 3:
            - Em "espanol": Forneça a tradução natural completa para o espanhol.
            - Em "ipa": Forneça a transcrição fonética IPA precisa de toda a frase em português do Brasil (pt-BR).
            - Em "pista": Inclua uma dica breve em espanhol (ex: "Preposição de lugar", "Verbo irregular no pretérito", "Expressão idiomática brasileira").
            """
            fallback_hist = "O aluno ingressou na plataforma para aprender português do Brasil. Crie frases úteis nível B1 com expressões cotidianas brasileiras."
        else:
            instrucciones = """
            Eres un experto profesor de inglés creador de ejercicios pedagógicos para un minijuego 'Cloze' (rellenar huecos).
            Analiza el historial reciente de conversación del estudiante (delimitado por <historial>) para detectar vocabulario clave, errores comunes o estructuras formativas útiles (preposiciones, phrasal verbs, colocaciones).
            Genera EXACTAMENTE 5 oraciones útiles, prácticas y naturales en inglés.

            REGLA 1 (ESTÁNDAR ESTRICTO SIN CORCHETES):
            - En "ingles": Escribe la oración completa en inglés, limpia, perfectamente estructurada y 100% natural.
            - ESTRICTAMENTE PROHIBIDO usar corchetes [ ], paréntesis de ocultar o guiones bajos (____) en "ingles". El texto debe ser inglés puro.

            REGLA 2 (PALABRA OCULTA):
            - En "palabra_oculta": Escribe la palabra exacta, phrasal verb o colocación clave que se encuentra dentro de la oración y que el estudiante debe completar.
            - La "palabra_oculta" DEBE existir textualmente dentro de la oración "ingles". Tampoco uses corchetes aquí.

            REGLA 3:
            - En "espanol": Provee la traducción natural completa al español.
            - En "ipa": Proporciona la transcripción fonética IPA ESTRICTAMENTE en inglés americano (General American, en-US, rótico con /r/ pronunciada, /ɑː/ en vez de /ɒ/, /oʊ/ en vez de /əʊ/; nunca británico RP) de toda la oración.
            - En "pista": Incluye una pista breve en español (ej: "Preposición de tiempo", "Verbo irregular en pasado", "Phrasal verb: descubrir").
            """
            fallback_hist = "El alumno ingresó a la plataforma por primera vez. Haz unas oraciones útiles nivel B1."

        historial_seguro = historial_texto.replace("</historial>", "")
        if not historial_seguro.strip():
            historial_seguro = fallback_hist

        usuario_input = f"<historial>\n{historial_seguro}\n</historial>"

        configuracion = types.GenerateContentConfig(
            system_instruction=instrucciones,
            response_mime_type="application/json",
            response_schema=list[OracionClozePropuesta],
            temperature=0.4,
        )

        response = client.models.generate_content(
            model=GEMINI_MODEL, contents=usuario_input, config=configuracion
        )

        respuesta_limpia = (
            response.text.replace("```json", "").replace("```", "").strip()
        )
        oraciones_ia = json.loads(respuesta_limpia)

        if isinstance(oraciones_ia, dict):
            oraciones_ia = next(
                (v for v in oraciones_ia.values() if isinstance(v, list)), []
            )

        insertadas = 0
        for oracion in oraciones_ia:
            ingles = (
                str(oracion.get("ingles", ""))
                .replace("[", "")
                .replace("]", "")
                .strip()
            )
            espanol = (
                str(oracion.get("espanol", ""))
                .replace("[", "")
                .replace("]", "")
                .strip()
            )
            palabra_oculta = (
                str(oracion.get("palabra_oculta", ""))
                .replace("[", "")
                .replace("]", "")
                .strip()
            )
            ipa = str(oracion.get("ipa", "")).strip()
            if ingles and espanol:
                nueva_oracion = OracionCloze(
                    ingles=ingles,
                    espanol=espanol,
                    user_id=user_id,
                    chat_id=0,
                    origen="ia",
                    palabra_oculta=palabra_oculta,
                    ipa=ipa,
                    idioma=idioma,
                )
                db.add(nueva_oracion)
                insertadas += 1

        db.commit()

        return {
            "mensaje": f"Se generaron e insertaron {insertadas} oraciones nuevas.",
            "exito": True,
            "idioma": idioma,
        }

    except Exception as e:
        db.rollback()
        return {"error": f"Error al generar con IA: {str(e)}"}


@router.delete("/cloze/{oracion_id}")
async def eliminar_ejercicio_cloze(
    oracion_id: int,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        stmt = select(OracionCloze).where(
            OracionCloze.id == oracion_id,
            OracionCloze.user_id == user_id,
        )
        ejercicio = db.scalars(stmt).first()
        if not ejercicio:
            return {"error": "Ejercicio no encontrado"}

        db.delete(ejercicio)
        db.commit()
        return {"exito": True, "mensaje": "Ejercicio eliminado"}
    except Exception as e:
        db.rollback()
        return {"error": f"Error eliminando ejercicio: {str(e)}"}
