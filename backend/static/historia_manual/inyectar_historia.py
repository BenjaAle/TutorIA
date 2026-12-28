import asyncio
import json
import os
import sys
import tempfile

# Uso desde la raíz del proyecto (PowerShell):
#   $env:DATABASE_URL="postgresql://TU_CADENA_DE_NEON"
#   .\backend\venv\Scripts\python.exe backend\static\historia_manual\inyectar_historia.py
#
# O desde backend\static\historia_manual\:
#   ..\..\venv\Scripts\python.exe inyectar_historia.py

# 1. Resolver rutas base
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PARENT_DIR = os.path.dirname(BASE_DIR)  # backend/static
BACKEND_DIR = os.path.dirname(PARENT_DIR)  # backend

if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

# pyrefly: ignore [missing-import]
from dotenv import load_dotenv
# pyrefly: ignore [missing-import]
import edge_tts

load_dotenv(os.path.join(BACKEND_DIR, ".env"))

JSON_PATH = os.path.join(BASE_DIR, "historia_manual.json")
TXT = [
    os.path.join(BASE_DIR, "texto_en.txt"),
    os.path.join(BASE_DIR, "texto_es.txt"),
    os.path.join(BASE_DIR, "texto_ipa.txt"),
    os.path.join(BASE_DIR, "texto_combinado.txt"),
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


async def generar_y_subir_linea(
    indice: int,
    texto: str,
    voz: str,
    folder_cloudinary: str,
    tmp_dir: str,
    semaforo: asyncio.Semaphore,
    subir_audio_cloudinary_fn,
) -> tuple[int, str]:
    if not texto:
        return indice, ""

    ruta_temp = os.path.join(tmp_dir, f"linea_{indice}.mp3")
    async with semaforo:
        for intento in range(1, 4):
            try:
                communicate = edge_tts.Communicate(texto, voz, rate="-7%")
                await communicate.save(ruta_temp)
                if os.path.exists(ruta_temp) and os.path.getsize(ruta_temp) > 0:
                    break
            except Exception as e:
                if intento == 3:
                    print(f"⚠️ Falló audio línea {indice}: {e}")
                    return indice, ""
                await asyncio.sleep(1.0 * intento)
        # Pequeña pausa para evitar rate limit en historias largas
        await asyncio.sleep(0.25)

    try:
        url = await subir_audio_cloudinary_fn(
            ruta_temp,
            folder=folder_cloudinary,
            public_id=f"linea_{indice}",
            audio_format="mp3",
        )
        return indice, url
    except Exception as e:
        print(f"⚠️ Falló subida a Cloudinary línea {indice}: {e}")
        return indice, ""


async def inyectar_historia():
    if not os.path.exists(JSON_PATH):
        print(f"Error: No encontré el archivo '{JSON_PATH}'.")
        print("Por favor ejecuta primero texto_a_json.py.")
        return

    with open(JSON_PATH, "r", encoding="utf-8") as f:
        try:
            datos = json.load(f)
        except json.JSONDecodeError:
            print("Error: Tu archivo JSON tiene un error de sintaxis.")
            return

    titulo = str(datos.get("titulo", "Historia Personalizada")).strip() or "Historia Personalizada"
    tematica = str(datos.get("tematica", "Manual")).strip() or "Manual"
    lineas = datos.get("lineas", [])
    idioma = str(datos.get("idioma", "")).strip().lower()

    if not lineas:
        print("Error: No encontré la propiedad 'lineas' en el JSON.")
        return

    if idioma not in ("en", "pt"):
        idioma = input("Idioma de la historia [en / pt] (Enter = en): ").strip().lower() or "en"
        if idioma not in ("en", "pt"):
            idioma = "en"

    # Configurar DATABASE_URL antes de importar database.py (soporta Neon PostgreSQL o SQLite local)
    raw_db_url = os.getenv("DATABASE_URL", "").strip()
    if not raw_db_url:
        print("\nNo se detectó DATABASE_URL en el entorno ni en backend/.env.")
        ingresada = input(
            "Pega tu DATABASE_URL de Neon (o presiona Enter para usar SQLite local): "
        ).strip()
        if ingresada:
            raw_db_url = ingresada

    if raw_db_url:
        pg_url = normalizar_database_url(raw_db_url)
        os.environ["DATABASE_URL"] = pg_url
        print("Destino BD: PostgreSQL (Producción / Neon)")
    else:
        print("Destino BD: SQLite local (backend/tutor.db)")

    # Importar módulos del backend después de normalizar DATABASE_URL
    from config import subir_audio_cloudinary
    from database import Base, SessionLocal, engine
    from db_models import Historia, LineaHistoria
    from languages import get_language_config

    Base.metadata.create_all(bind=engine)

    cfg_idioma = get_language_config(idioma)
    voz_elegida = cfg_idioma.get("tts_voz", "en-US-AvaNeural")

    correo_default = os.getenv("ANKI_CONNECT_OWNER_EMAIL", "").strip().lower()
    if correo_default:
        entrada_correo = input(
            f"Ingresa tu correo (Enter = {correo_default}): "
        ).strip().lower()
        user_id = entrada_correo or correo_default
    else:
        user_id = input("Ingresa tu correo: ").strip().lower()

    if not user_id:
        print("Error: Debes ingresar un correo válido.")
        return

    print(
        f"\nInyectando '{titulo}' ({idioma.upper()}, {len(lineas)} líneas, voz {voz_elegida})..."
    )

    db = SessionLocal()
    try:
        # 1. Insertar historia principal para obtener su ID real en Neon / SQLite
        nueva_historia = Historia(
            titulo=titulo,
            tematica=tematica,
            fijada=False,
            user_id=user_id,
            idioma=idioma,
        )
        db.add(nueva_historia)
        db.commit()
        db.refresh(nueva_historia)
        historia_id = nueva_historia.id

        # 2. Generar audios con Edge-TTS y subirlos a Cloudinary en la misma carpeta que la app
        folder_cloudinary = f"tutoria/historias/historia_{historia_id}"
        print(
            f"Generando y subiendo {len(lineas)} audios a Cloudinary ({folder_cloudinary})..."
        )

        semaforo = asyncio.Semaphore(4)
        urls_por_indice: dict[int, str] = {}

        with tempfile.TemporaryDirectory() as tmp_dir:
            tareas = [
                generar_y_subir_linea(
                    i,
                    str(linea.get("en", "")).strip(),
                    voz_elegida,
                    folder_cloudinary,
                    tmp_dir,
                    semaforo,
                    subir_audio_cloudinary,
                )
                for i, linea in enumerate(lineas)
            ]
            resultados = await asyncio.gather(*tareas)
            for idx, url in resultados:
                urls_por_indice[idx] = url

        # 3. Insertar todas las líneas con su URL de Cloudinary
        for i, linea in enumerate(lineas):
            db.add(
                LineaHistoria(
                    historia_id=historia_id,
                    orden=i,
                    oracion_en=str(linea.get("en", "")).strip(),
                    oracion_es=str(linea.get("es", "")).strip(),
                    ruta_audio=urls_por_indice.get(i, ""),
                    oracion_ipa=str(linea.get("ipa", "")).strip(),
                )
            )

        db.commit()
        subidos_ok = sum(1 for u in urls_por_indice.values() if u)
        print(
            f"\n✅ '{titulo}' (ID #{historia_id}) inyectada con {subidos_ok}/{len(lineas)} audios en Cloudinary."
        )
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

    # 4. Limpiar los 3 archivos .txt temporales
    print("\nIniciando limpieza: vaciando archivos temporales...")
    for archivo_txt in TXT:
        if os.path.exists(archivo_txt):
            try:
                with open(archivo_txt, "w", encoding="utf-8"):
                    pass
                print(f"🧹 Vaciado: {os.path.basename(archivo_txt)}")
            except Exception as e:
                print(f"⚠️ No se pudo vaciar {os.path.basename(archivo_txt)}: {e}")


if __name__ == "__main__":
    asyncio.run(inyectar_historia())
