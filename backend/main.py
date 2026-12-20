import os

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
from database import Base, engine
import db_models  # noqa: F401 - registra todos los modelos en Base.metadata
from routers import chats, anki, historias, fonetica, vocabulario, ejercicios, speaking, shadowing

# Inicializar Firebase Admin
cred = credentials.Certificate("credenciales_firebase.json")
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
    os.makedirs("static/audios", exist_ok=True)
    os.makedirs("static/audios/speaking", exist_ok=True)
    os.makedirs("static/audios/shadowing", exist_ok=True)


iniciar_bd()

app = FastAPI(title="Tutor de Inglés con IA")

# 1. Configurar CORS
app.add_middleware(
    CORSMiddleware,  # Permite que la web en React (Vite) pueda hacer peticiones a este backend
    allow_origins=["http://localhost:5173"],  # El puerto de Vite (React)
    allow_credentials=True,  # Permite enviar cookies y cabeceras de autenticación
    allow_methods=[
        "*"
    ],  # Permite todos los métodos HTTP (GET, POST, PUT, DELETE, etc.)
    allow_headers=["*"],  # Permite todas las cabeceras HTTP
)

# Permiso para ver la carpeta static
app.mount("/static", StaticFiles(directory="static"), name="static")

# Routers
app.include_router(chats.router)
app.include_router(anki.router)
app.include_router(historias.router)
app.include_router(fonetica.router)
app.include_router(vocabulario.router)
app.include_router(ejercicios.router)
app.include_router(speaking.router, prefix="/api/speaking") # prefijo a las rutas de speaking.py
app.include_router(shadowing.router, prefix="/api/speaking") # prefijo a las rutas de shadowing.py
app.include_router(shadowing.router, prefix="/api") # compatibilidad para /api/shadowing
