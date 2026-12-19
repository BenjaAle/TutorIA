import json
import random

# pyrefly: ignore [missing-import]
from fastapi import APIRouter, Depends
from sqlalchemy import select, text, or_
from sqlalchemy.orm import Session
from google.genai import types

from config import (
    get_current_user,
    client,
    GEMINI_MODEL,
)
from languages import get_current_language
from database import get_db
from db_models import OracionCloze
from models import OracionClozePropuesta

router = APIRouter(prefix="/ejercicios", tags=["Ejercicios"])


@router.get("/cloze")
def obtener_oraciones_cloze(
    origen: str = "anki",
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
        filas = db.scalars(stmt).all()

        if not filas:
            return {"oraciones": []}

        oraciones = [f.to_dict() for f in filas]
        return {"oraciones": oraciones}
    except Exception as e:
        return {"error": f"Error obteniendo oraciones: {str(e)}"}


@router.post("/generar_cloze")
def generar_cloze_con_ia(
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    try:
        # Obtener los últimos 20 mensajes del usuario filtrando por chat de este idioma si es posible
        stmt_mensajes = text(
            """SELECT m.rol, m.texto FROM mensajes m
               LEFT JOIN chats c ON m.chat_id = c.id
               WHERE m.user_id = :user_id 
               AND (c.idioma = :idioma OR (:idioma = 'en' AND (c.idioma IS NULL OR c.idioma = 'en')))
               ORDER BY m.id DESC LIMIT 20"""
        )
        mensajes_raw = db.execute(
            stmt_mensajes, {"user_id": user_id, "idioma": idioma}
        ).fetchall()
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
            - Em "espanhol": Forneça a tradução natural completa para o espanhol.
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
            if ingles and espanol:
                nueva_oracion = OracionCloze(
                    ingles=ingles,
                    espanol=espanol,
                    user_id=user_id,
                    chat_id=0,
                    origen="ia",
                    palabra_oculta=palabra_oculta,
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
