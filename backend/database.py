import os
from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

load_dotenv()

# Resolver la ruta local de SQLite de forma absoluta respecto a este archivo
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "tutor.db")

raw_database_url = os.getenv("DATABASE_URL", "").strip()

if raw_database_url:
    # Render/Supabase/Heroku a veces entregan el prefijo "postgres://" que SQLAlchemy 2.x requiere como "postgresql://"
    if raw_database_url.startswith("postgres://"):
        DATABASE_URL = raw_database_url.replace("postgres://", "postgresql://", 1)
    else:
        DATABASE_URL = raw_database_url
else:
    DATABASE_URL = f"sqlite:///{DB_PATH}"

IS_SQLITE = DATABASE_URL.startswith("sqlite")

if IS_SQLITE:
    # check_same_thread=False es necesario en SQLite con FastAPI debido a múltiples hilos de ejecución
    engine = create_engine(
        DATABASE_URL,
        connect_args={"check_same_thread": False},
    )
else:
    # PostgreSQL (Neon / Supabase / Render): pool_pre_ping reconecta automáticamente conexiones inactivas
    engine = create_engine(
        DATABASE_URL,
        pool_pre_ping=True,
        pool_recycle=300,
    )

# Facilita la creación de sesiones para interactuar con la BD
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# Clase base de la que heredarán los modelos de SQLAlchemy
Base = declarative_base()


# Sirve para inyectar la sesión de BDD en los endpoints
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()  # cerrar la conexión después de cada petición
