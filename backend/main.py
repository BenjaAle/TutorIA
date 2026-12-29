import json
import os

# pyrefly: ignore [missing-import]
from dotenv import load_dotenv

# pyrefly: ignore [missing-import]
import firebase_admin

# pyrefly: ignore [missing-import]
from firebase_admin import credentials

# pyrefly: ignore [missing-import]
from fastapi import FastAPI

# pyrefly: ignore [missing-import]
from fastapi.staticfiles import StaticFiles  # Para que la web lea estaticos js y css

# pyrefly: ignore [missing-import]
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text
from database import Base, IS_SQLITE, engine
import db_models  # noqa: F401 - registra todos los modelos en Base.metadata
from routers import chats, anki, historias, fonetica, vocabulario, ejercicios, speaking, shadowing, flashcards

load_dotenv()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Inicializar Firebase Admin (prioriza variable de entorno JSON en producción, o archivo local en desarrollo)
if not firebase_admin._apps:
    firebase_json_env = os.getenv("FIREBASE_CREDENTIALS_JSON", "").strip()
    if firebase_json_env:
        cred_dict = json.loads(firebase_json_env)
        # Normalizar saltos de línea literales "\\n" en la clave privada si vienen escapados desde el panel de env vars
        if isinstance(cred_dict.get("private_key"), str):
            cred_dict["private_key"] = cred_dict["private_key"].replace("\\n", "\n")
        cred = credentials.Certificate(cred_dict)
    else:
        cred_path = os.path.join(BASE_DIR, "credenciales_firebase.json")
        cred = credentials.Certificate(cred_path)
    firebase_admin.initialize_app(cred)


# Inicializar la base de datos (compatible con SQLite local y PostgreSQL en producción)
def iniciar_bd():
    # 1. Crear todas las tablas definidas en db_models.py si no existen
    Base.metadata.create_all(bind=engine)

    # 2. Migraciones ligeras de columnas faltantes para bases de datos ya existentes
    columnas_esperadas = {
        "chats": [
            ("user_id", "TEXT"),
            ("mision_id", "TEXT"),
            ("idioma", "TEXT DEFAULT 'en'"),
        ],
        "mensajes": [
            ("user_id", "TEXT"),
        ],
        "historias": [
            ("fijada", "BOOLEAN DEFAULT FALSE"),
            ("user_id", "TEXT"),
            ("idioma", "TEXT DEFAULT 'en'"),
        ],
        "lineas_historia": [
            ("oracion_ipa", "TEXT"),
            ("mejor_score", "INTEGER"),
        ],
        "vocabulario_anki": [
            ("user_id", "TEXT DEFAULT 'migrado'"),
            ("idioma", "TEXT DEFAULT 'en'"),
        ],
        "oraciones_cloze": [
            ("mejor_score", "INTEGER"),
            ("idioma", "TEXT DEFAULT 'en'"),
            ("ipa", "TEXT DEFAULT ''"),
            ("nivel_srs", "INTEGER DEFAULT 0"),
            ("aciertos", "INTEGER DEFAULT 0"),
            ("fallos", "INTEGER DEFAULT 0"),
            ("ultimo_repaso", "TEXT"),
            ("proximo_repaso", "TEXT"),
        ],
        "evaluaciones_speaking": [
            ("idioma", "TEXT DEFAULT 'en'"),
        ],
        "frases_shadowing": [
            ("idioma", "TEXT DEFAULT 'en'"),
        ],
    }

    inspector = inspect(engine)
    tablas_existentes = set(inspector.get_table_names())

    with engine.begin() as conn:
        for tabla, columnas in columnas_esperadas.items():
            if tabla not in tablas_existentes:
                continue
            existentes = {col["name"] for col in inspector.get_columns(tabla)}
            for col_name, col_type in columnas:
                if col_name not in existentes:
                    conn.execute(
                        text(f"ALTER TABLE {tabla} ADD COLUMN {col_name} {col_type}")
                    )

    # Crear carpeta para audios estáticos / temporales locales si no existen
    static_dir = os.path.join(BASE_DIR, "static")
    os.makedirs(os.path.join(static_dir, "audios"), exist_ok=True)
    os.makedirs(os.path.join(static_dir, "audios", "speaking"), exist_ok=True)
    os.makedirs(os.path.join(static_dir, "audios", "shadowing"), exist_ok=True)


iniciar_bd()

app = FastAPI(title="TutorIA API")


# 1. Configurar CORS dinámico (desarrollo local + FRONTEND_URL / CORS_ORIGINS en producción)
def _construir_origenes_cors() -> list[str]:
    origenes = {
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    }
    for env_key in ("FRONTEND_URL", "CORS_ORIGINS"):
        raw = os.getenv(env_key, "").strip()
        if raw:
            for item in raw.split(","):
                limpio = item.strip().rstrip("/")
                if limpio:
                    origenes.add(limpio)
    return sorted(origenes)


app.add_middleware(
    CORSMiddleware,
    allow_origins=_construir_origenes_cors(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "database": "sqlite" if IS_SQLITE else "postgresql",
    }


# Permiso para ver la carpeta static (fonemas estáticos)
app.mount(
    "/static",
    StaticFiles(directory=os.path.join(BASE_DIR, "static")),
    name="static",
)

# Routers
app.include_router(chats.router)
app.include_router(anki.router)
app.include_router(historias.router)
app.include_router(fonetica.router)
app.include_router(vocabulario.router)
app.include_router(ejercicios.router)
app.include_router(speaking.router, prefix="/api/speaking")
app.include_router(shadowing.router, prefix="/api/speaking")
app.include_router(shadowing.router, prefix="/api")
app.include_router(flashcards.router)
