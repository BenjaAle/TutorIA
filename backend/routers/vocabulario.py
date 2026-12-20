# pyrefly: ignore [missing-import]
from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from config import get_current_user
from database import get_db
from db_models import VocabularioAnki
from languages import get_current_language

router = APIRouter()


@router.get("/api/vocabulario")
async def obtener_vocabulario(
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    cond_idioma = (
        or_(VocabularioAnki.idioma == "en", VocabularioAnki.idioma.is_(None))
        if idioma == "en"
        else (VocabularioAnki.idioma == idioma)
    )
    stmt = select(VocabularioAnki.palabra).where(
        VocabularioAnki.user_id == user_id,
        cond_idioma,
    )
    return list(db.scalars(stmt).all())


@router.post("/api/vocabulario")
async def guardar_vocabulario(
    request: Request,
    user_id: str = Depends(get_current_user),
    idioma: str = Depends(get_current_language),
    db: Session = Depends(get_db),
):
    # Extraemos los datos del frontend usando await
    datos = await request.json()

    # Manejar lista de palabras o palabra individual
    palabras = list(datos.get("palabras", []))
    palabra_unica = datos.get("palabra", "")

    if isinstance(palabra_unica, str) and palabra_unica.strip():
        palabras.append(palabra_unica.strip())

    for p in palabras:
        if isinstance(p, str) and p.strip():
            limpia = p.strip()
            existe = db.scalar(
                select(VocabularioAnki).where(
                    func.lower(VocabularioAnki.palabra) == limpia.lower(),
                    VocabularioAnki.user_id == user_id,
                    VocabularioAnki.idioma == idioma,
                )
            )
            if existe:
                continue
            try:
                db.add(
                    VocabularioAnki(
                        palabra=limpia,
                        user_id=user_id,
                        idioma=idioma,
                    )
                )
                db.commit()
            except IntegrityError:
                db.rollback()  # Si la palabra ya existe (ej. restricción UNIQUE heredada), se ignora

    return {"status": "guardado"}
