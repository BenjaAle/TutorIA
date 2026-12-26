from config import GEMINI_MODEL, client, get_current_user
from languages import get_current_language
# pyrefly: ignore [missing-import]
from google.genai import types
from models import Mensaje, RenombrarRequest, NuevoChat
# pyrefly: ignore [missing-import]
from fastapi import APIRouter, Depends
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from database import get_db
from db_models import Chat, MensajeDB

router = APIRouter()


@router.post("/crear_chat")
def crear_chat(
    datos: NuevoChat,
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    nuevo_chat = Chat(titulo=datos.titulo, user_id=user_id, idioma=idioma)
    db.add(nuevo_chat)
    db.commit()
    db.refresh(nuevo_chat)
    return {"chat_id": nuevo_chat.id, "titulo": nuevo_chat.titulo, "idioma": idioma}


@router.get("/chats")
def obtener_chats(
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    cond_idioma = (
        or_(Chat.idioma == "en", Chat.idioma.is_(None))
        if idioma == "en"
        else (Chat.idioma == idioma)
    )
    stmt = (
        select(Chat)
        .where(Chat.user_id == user_id, cond_idioma)
        .order_by(Chat.id.desc())
    )
    filas = db.scalars(stmt).all()
    return [
        {"id": c.id, "titulo": c.titulo, "idioma": c.idioma or "en"}
        for c in filas
    ]


@router.put("/chats/{chat_id}")
def renombrar_chat(
    chat_id: int,
    req: RenombrarRequest,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = db.scalar(
        select(Chat).where(Chat.id == chat_id, Chat.user_id == user_id)
    )
    if chat:
        chat.titulo = req.titulo
        db.commit()
    return {"mensaje": "Renombrado exitosamente"}


@router.delete("/chats/{chat_id}")
def eliminar_chat(
    chat_id: int,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.execute(
        delete(MensajeDB).where(
            MensajeDB.chat_id == chat_id, MensajeDB.user_id == user_id
        )
    )
    db.execute(
        delete(Chat).where(Chat.id == chat_id, Chat.user_id == user_id)
    )
    db.commit()
    return {"mensaje": "Eliminado exitosamente"}


@router.get("/chats/{chat_id}/mensajes")
def obtener_mensajes(
    chat_id: int,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(MensajeDB)
        .where(MensajeDB.chat_id == chat_id, MensajeDB.user_id == user_id)
        .order_by(MensajeDB.id.asc())
    )
    filas = db.scalars(stmt).all()
    return [{"rol": m.rol, "texto": m.texto} for m in filas]


@router.post("/chat")
def conversar(
    mensaje: Mensaje,
    user_id: str = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        # Determinar el idioma del chat actual
        chat = db.get(Chat, mensaje.chat_id)
        chat_idioma = (chat.idioma if (chat and chat.idioma) else "en")

        # A) Guardamos lo que dijo el usuario
        msg_user = MensajeDB(
            chat_id=mensaje.chat_id,
            rol="user",
            texto=mensaje.texto,
            user_id=user_id,
        )
        db.add(msg_user)
        db.commit()

        # B) Reconstruimos la memoria para Gemini, leyendo la base de datos
        stmt_hist = (
            select(MensajeDB)
            .where(MensajeDB.chat_id == mensaje.chat_id)
            .order_by(MensajeDB.id.desc())
            .limit(15)
        )
        historial_bd = list(db.scalars(stmt_hist).all())
        historial_bd.reverse()

        historial_gemini = []
        # Pasamos todos los mensajes menos el último (que es el que enviaremos ahora)
        for m in historial_bd[:-1]:
            gemini_rol = "user" if m.rol == "user" else "model"
            historial_gemini.append(
                types.Content(
                    role=gemini_rol, parts=[types.Part.from_text(text=m.texto)]
                )
            )

        regla_formato = (
            " REGLA DE FORMATO: Nunca uses sintaxis LaTeX (como $\\rightarrow$, $\\to$ o fórmulas entre $); "
            "usa directamente símbolos Unicode simples como →, ←, ↔, ≠."
        )

        if chat_idioma == "pt":
            system_instruction = (
                "Eres un amigable y experto tutor de portugués de Brasil para hispanohablantes. "
                "Responde de forma concisa, conversacional y educativa. "
                "REGLA DE IDIOMA: Responde siempre en el mismo idioma en que te escriba el usuario. "
                "Si el usuario te escribe o hace preguntas en español, respóndele y explícale en español (incluyendo ejemplos, expresiones y vocabulario natural de portugués de Brasil). "
                "Si el usuario te escribe en portugués para practicar conversación, respóndele de forma natural y fluida en portugués de Brasil, dando correcciones amigables y constructivas si comete algún error."
                + regla_formato
            )
        else:
            system_instruction = (
                "Eres un amigable y experto tutor de inglés. Responde de forma concisa, conversacional y educativa."
                + regla_formato
            )

        # C) Creamos la sesión de IA inyectándole la memoria del pasado
        chat_ia = client.chats.create(
            model=GEMINI_MODEL,
            config={"system_instruction": system_instruction},
            history=historial_gemini,
        )

        # D) Le enviamos el mensaje actual
        respuesta = chat_ia.send_message(mensaje.texto)

        # E) Guardamos la respuesta de la IA
        msg_bot = MensajeDB(
            chat_id=mensaje.chat_id,
            rol="bot",
            texto=respuesta.text,
            user_id=user_id,
        )
        db.add(msg_bot)
        db.commit()

        return {"respuesta": respuesta.text}
    except Exception as e:
        db.rollback()
        return {"respuesta": f"Error: {str(e)}"}
