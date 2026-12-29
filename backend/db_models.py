from sqlalchemy import BigInteger, Boolean, Integer, String, Text, Float, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from database import Base
import json


class Chat(Base):
    __tablename__ = "chats"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    titulo: Mapped[str] = mapped_column(Text, nullable=False, default="")
    user_id: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    mision_id: Mapped[str | None] = mapped_column(String, nullable=True)
    idioma: Mapped[str | None] = mapped_column(String, nullable=True, default="en", index=True)


class MensajeDB(Base):
    __tablename__ = "mensajes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    chat_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    rol: Mapped[str] = mapped_column(String, nullable=False)
    texto: Mapped[str] = mapped_column(Text, nullable=False)
    extraido: Mapped[int | None] = mapped_column(Integer, nullable=True, default=0)
    user_id: Mapped[str | None] = mapped_column(String, nullable=True, index=True)


class Historia(Base):
    __tablename__ = "historias"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    titulo: Mapped[str] = mapped_column(Text, nullable=False, default="")
    tematica: Mapped[str | None] = mapped_column(Text, nullable=True, default="")
    fijada: Mapped[bool | None] = mapped_column(Boolean, nullable=True, default=False)
    user_id: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    idioma: Mapped[str | None] = mapped_column(String, nullable=True, default="en", index=True)


class LineaHistoria(Base):
    __tablename__ = "lineas_historia"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    historia_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    orden: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    oracion_en: Mapped[str] = mapped_column(Text, nullable=False, default="")
    oracion_es: Mapped[str] = mapped_column(Text, nullable=False, default="")
    ruta_audio: Mapped[str | None] = mapped_column(Text, nullable=True, default="")
    oracion_ipa: Mapped[str | None] = mapped_column(Text, nullable=True, default="")
    mejor_score: Mapped[int | None] = mapped_column(Integer, nullable=True)


class VocabularioAnki(Base):
    __tablename__ = "vocabulario_anki"

    palabra: Mapped[str] = mapped_column(String, primary_key=True)
    user_id: Mapped[str] = mapped_column(String, primary_key=True, default="migrado")
    idioma: Mapped[str] = mapped_column(String, primary_key=True, default="en")


class OracionCloze(Base):
    __tablename__ = "oraciones_cloze"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ingles: Mapped[str] = mapped_column(Text, nullable=False)
    espanol: Mapped[str] = mapped_column(Text, nullable=False)
    user_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    chat_id: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    origen: Mapped[str] = mapped_column(String, nullable=False, default="anki")
    palabra_oculta: Mapped[str] = mapped_column(String, nullable=False, default="")
    ipa: Mapped[str | None] = mapped_column(Text, nullable=True, default="")
    mejor_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    idioma: Mapped[str] = mapped_column(String, nullable=False, default="en", index=True)
    nivel_srs: Mapped[int | None] = mapped_column(Integer, nullable=True, default=0)
    aciertos: Mapped[int | None] = mapped_column(Integer, nullable=True, default=0)
    fallos: Mapped[int | None] = mapped_column(Integer, nullable=True, default=0)
    ultimo_repaso: Mapped[str | None] = mapped_column(String, nullable=True)
    proximo_repaso: Mapped[str | None] = mapped_column(String, nullable=True)

    def to_dict(self) -> dict:
        """Serializa el modelo a un diccionario compatible con las respuestas JSON esperadas por el frontend."""
        return {
            "id": self.id,
            "ingles": self.ingles,
            "espanol": self.espanol,
            "user_id": self.user_id,
            "chat_id": self.chat_id,
            "origen": self.origen,
            "palabra_oculta": self.palabra_oculta,
            "ipa": self.ipa or "",
            "mejor_score": self.mejor_score,
            "idioma": self.idioma,
            "nivel_srs": self.nivel_srs or 0,
            "aciertos": self.aciertos or 0,
            "fallos": self.fallos or 0,
            "ultimo_repaso": self.ultimo_repaso,
            "proximo_repaso": self.proximo_repaso,
        }


class EvaluacionSpeaking(Base):
    __tablename__ = "evaluaciones_speaking"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    fecha: Mapped[str] = mapped_column(String, nullable=True)
    topic: Mapped[str] = mapped_column(Text, nullable=False, default="")
    duracion_segundos: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    ruta_audio: Mapped[str] = mapped_column(Text, nullable=False, default="")
    overall_score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    nivel_cefr: Mapped[str] = mapped_column(String, nullable=False, default="")
    transcripcion: Mapped[str] = mapped_column(Text, nullable=False, default="")
    detalles_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    idioma: Mapped[str] = mapped_column(String, nullable=False, default="en", index=True)

    def to_dict(self) -> dict:
        try:
            detalles = json.loads(self.detalles_json)
        except Exception:
            detalles = {}
        if isinstance(detalles, dict):
            detalles["ruta_audio"] = self.ruta_audio
            detalles["duracion_segundos"] = self.duracion_segundos
            detalles["topic"] = self.topic
        return {
            "id": self.id,
            "user_id": self.user_id,
            "fecha": self.fecha,
            "topic": self.topic,
            "duracion_segundos": self.duracion_segundos,
            "ruta_audio": self.ruta_audio,
            "overall_score": self.overall_score,
            "nivel_cefr": self.nivel_cefr,
            "transcripcion": self.transcripcion,
            "detalles": detalles,
        }


class SpeakingAnkiItem(Base):
    __tablename__ = "speaking_anki_items"
    __table_args__ = (
        UniqueConstraint("user_id", "item_key", name="uq_user_item_key"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    item_key: Mapped[str] = mapped_column(String, nullable=False, index=True)
    fecha: Mapped[str] = mapped_column(String, nullable=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "item_key": self.item_key,
            "fecha": self.fecha,
        }


class FraseShadowingDB(Base):
    __tablename__ = "frases_shadowing"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    en: Mapped[str] = mapped_column(Text, nullable=False)
    es: Mapped[str] = mapped_column(Text, nullable=False)
    ipa: Mapped[str] = mapped_column(Text, nullable=False, default="")
    foco_ritmo: Mapped[str] = mapped_column(Text, nullable=False, default="")
    audio: Mapped[str] = mapped_column(Text, nullable=False, default="")
    categoria: Mapped[str] = mapped_column(String, nullable=False, default="")
    nivel: Mapped[str] = mapped_column(String, nullable=False, default="B1")
    mejor_score: Mapped[int] = mapped_column(Integer, nullable=True)
    fecha: Mapped[str] = mapped_column(String, nullable=True)
    idioma: Mapped[str] = mapped_column(String, nullable=False, default="en", index=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "en": self.en,
            "es": self.es,
            "ipa": self.ipa,
            "foco_ritmo": self.foco_ritmo,
            "audio": self.audio,
            "categoria": self.categoria,
            "nivel": self.nivel,
            "mejor_score": self.mejor_score,
            "origen": "Generado con IA",
            "contexto": f"{self.categoria} • {self.nivel}",
            "fecha": self.fecha,
            "idioma": self.idioma,
        }


class ShadowingDescartado(Base):
    __tablename__ = "shadowing_descartados"
    __table_args__ = (
        UniqueConstraint("user_id", "item_id", name="uq_user_shadowing_descartado"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    item_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    fecha: Mapped[str] = mapped_column(String, nullable=True)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "item_id": self.item_id,
            "fecha": self.fecha,
        }


class Flashcard(Base):
    __tablename__ = "flashcards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    idioma: Mapped[str] = mapped_column(String, nullable=False, default="en", index=True)
    categoria: Mapped[str] = mapped_column(String, nullable=False, default="Vocabulario", index=True)
    frente: Mapped[str] = mapped_column(Text, nullable=False, default="")
    ipa: Mapped[str | None] = mapped_column(Text, nullable=True, default="")
    reverso: Mapped[str] = mapped_column(Text, nullable=False, default="")
    ejemplos_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    nota_uso: Mapped[str | None] = mapped_column(Text, nullable=True, default="")
    nivel_cefr: Mapped[str] = mapped_column(String, nullable=False, default="B1")
    termino_imagen: Mapped[str | None] = mapped_column(String, nullable=True, default="")
    imagen_url: Mapped[str | None] = mapped_column(Text, nullable=True, default="")
    sin_imagen: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    imagen_buscada: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    audio_frente_url: Mapped[str | None] = mapped_column(Text, nullable=True, default="")
    ocultar_ejemplos: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    incluir_escritura: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    palabra_escritura: Mapped[str | None] = mapped_column(String, nullable=True, default="")
    anki_note_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    creada_en: Mapped[str | None] = mapped_column(String, nullable=True)

    def get_ejemplos(self) -> list[dict]:
        try:
            data = json.loads(self.ejemplos_json or "[]")
            return data if isinstance(data, list) else []
        except Exception:
            return []

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "idioma": self.idioma,
            "categoria": self.categoria,
            "frente": self.frente,
            "ipa": self.ipa or "",
            "reverso": self.reverso,
            "ejemplos": self.get_ejemplos(),
            "nota_uso": self.nota_uso or "",
            "nivel_cefr": self.nivel_cefr or "B1",
            "termino_imagen": self.termino_imagen or "",
            "imagen_url": self.imagen_url or "",
            "sin_imagen": bool(self.sin_imagen),
            "imagen_buscada": bool(self.imagen_buscada),
            "audio_frente_url": self.audio_frente_url or "",
            "ocultar_ejemplos": bool(self.ocultar_ejemplos),
            "incluir_escritura": bool(self.incluir_escritura),
            "palabra_escritura": self.palabra_escritura or "",
            "anki_note_id": self.anki_note_id,
            "creada_en": self.creada_en,
        }


class FlashcardEstado(Base):
    __tablename__ = "flashcard_estados"
    __table_args__ = (
        UniqueConstraint("flashcard_id", "tipo_tarjeta", name="uq_flashcard_tipo_tarjeta"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    flashcard_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    user_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    idioma: Mapped[str] = mapped_column(String, nullable=False, default="en", index=True)
    tipo_tarjeta: Mapped[str] = mapped_column(String, nullable=False, default="reconocimiento")
    estado: Mapped[str] = mapped_column(String, nullable=False, default="new", index=True)
    due_at: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    ultimo_repaso: Mapped[str | None] = mapped_column(String, nullable=True)
    reps: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    lapses: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    fsrs_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")



