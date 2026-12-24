import os
import re
import json
import tempfile
import urllib.request
import asyncio
# pyrefly: ignore [missing-import]
import cloudinary
# pyrefly: ignore [missing-import]
import cloudinary.uploader
# pyrefly: ignore [missing-import]
import cloudinary.api
# pyrefly: ignore [missing-import]
import edge_tts
# pyrefly: ignore [missing-import]
from dotenv import load_dotenv
# pyrefly: ignore [missing-import]
from fastapi import Depends, HTTPException, status
# pyrefly: ignore [missing-import]
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
# pyrefly: ignore [missing-import]
from firebase_admin import auth as firebase_auth
# pyrefly: ignore [missing-import]
from google import genai

load_dotenv()

api_key_gemini = os.getenv("GEMINI_API_KEY")
api_key_pexels = os.getenv("PEXELS_API_KEY")

# Cloudinary
CLOUDINARY_CLOUD_NAME = os.getenv("CLOUD_NAME")
CLOUDINARY_API_KEY = os.getenv("CLOUD_API_KEY")
CLOUDINARY_API_SECRET = os.getenv("CLOUD_API_SECRET")

if not api_key_gemini or not api_key_pexels or not CLOUDINARY_CLOUD_NAME or not CLOUDINARY_API_KEY or not CLOUDINARY_API_SECRET:
    raise ValueError("No se encontraron las claves de API")

cloudinary.config(
    cloud_name=CLOUDINARY_CLOUD_NAME,
    api_key=CLOUDINARY_API_KEY,
    api_secret=CLOUDINARY_API_SECRET,
    secure=True,
)

GEMINI_MODEL = "gemini-2.5-flash"
client = genai.Client(api_key=api_key_gemini)
security = HTTPBearer()

from languages import get_language_config, LANGUAGES, DEFAULT_LANGUAGE

# Configuraciones de Anki
NOMBRE_MAZO = "Ingles_IA"
NOMBRE_TIPO_CARTA = "Basic"
CAMPO_FRENTE = "Front"
CAMPO_REVERSO = "Back"


def get_deck_name(idioma: str = "en", categoria: str = "Vocabulario") -> str:
    cfg = get_language_config(idioma)
    mazo_base = cfg.get("mazo_anki", "Ingles_IA")
    return f"{mazo_base}::{categoria}"


# Autenticación
def get_current_user(cred: HTTPAuthorizationCredentials = Depends(security)):
    try:
        decoded_token = firebase_auth.verify_id_token(cred.credentials)
        return decoded_token.get("email") or decoded_token.get("uid")
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciales invalidas o expiradas",
            headers={"WWW-Authenticate": "Bearer"},
        )


VOCAL_TTS = "en-US-AvaNeural"
audio_sem = asyncio.Semaphore(5)
cloudinary_sem = asyncio.Semaphore(5)


async def subir_audio_cloudinary(
    ruta_local: str, folder: str, public_id: str, audio_format: str | None = None
) -> str:
    """Sube un archivo de audio local a Cloudinary (resource_type='video') y retorna su secure_url."""
    if not os.path.exists(ruta_local) or os.path.getsize(ruta_local) == 0:
        return ""

    upload_kwargs = {
        "resource_type": "video",
        "folder": folder,
        "public_id": public_id,
        "overwrite": True,
    }
    if audio_format:
        upload_kwargs["format"] = audio_format

    async with cloudinary_sem:
        resultado = await asyncio.to_thread(
            cloudinary.uploader.upload, ruta_local, **upload_kwargs
        )
    return str(resultado.get("secure_url", "")).strip()


async def subir_bytes_audio_cloudinary(
    audio_bytes: bytes,
    ext: str,
    folder: str,
    public_id: str,
) -> str:
    """Guarda bytes de audio en un archivo temporal, los sube a Cloudinary y borra el temporal."""
    if not audio_bytes:
        return ""

    ext_limpia = (ext or "webm").lstrip(".").lower()
    fd, temp_path = tempfile.mkstemp(suffix=f".{ext_limpia}")
    os.close(fd)
    try:
        with open(temp_path, "wb") as f:
            f.write(audio_bytes)
        return await subir_audio_cloudinary(
            temp_path, folder=folder, public_id=public_id
        )
    except Exception as e:
        print(f"Aviso: Fallo subiendo bytes de audio a Cloudinary ({public_id}): {str(e)}")
        return ""
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


async def generar_y_subir_audio_cloudinary(
    texto: str,
    folder: str,
    public_id: str,
    voz=None,
    idioma: str = "en",
    retries: int = 3,
) -> str:
    """Genera el MP3 con Edge-TTS en un archivo temporal, lo sube a Cloudinary y borra el temporal."""
    if not texto or not texto.strip():
        return ""

    fd, temp_path = tempfile.mkstemp(suffix=".mp3")
    os.close(fd)
    try:
        await generar_audio(texto, temp_path, voz=voz, idioma=idioma, retries=retries)
        if not os.path.exists(temp_path) or os.path.getsize(temp_path) == 0:
            return ""
        return await subir_audio_cloudinary(
            temp_path, folder=folder, public_id=public_id, audio_format="mp3"
        )
    except Exception as e:
        print(f"Aviso: Fallo subiendo audio a Cloudinary ({public_id}): {str(e)}")
        return ""
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


def extraer_public_id_cloudinary(url: str) -> str:
    """Extrae el public_id de una URL de Cloudinary (sin versión ni extensión)."""
    if not url or "res.cloudinary.com" not in url or "/upload/" not in url:
        return ""
    sin_query = url.split("?", 1)[0]
    parte = sin_query.split("/upload/", 1)[1]
    # Quitar segmento de versión v123456789/ si existe
    parte = re.sub(r"^v\d+/", "", parte)
    # Quitar extensión (.mp3, .webm, etc.)
    public_id, _ = os.path.splitext(parte)
    return public_id.strip("/")


def eliminar_audio_cloudinary(url: str) -> bool:
    """Elimina un audio individual de Cloudinary a partir de su secure_url."""
    public_id = extraer_public_id_cloudinary(url)
    if not public_id:
        return False
    try:
        cloudinary.uploader.destroy(
            public_id, resource_type="video", invalidate=True
        )
        return True
    except Exception as e:
        print(f"Aviso: No se pudo eliminar audio de Cloudinary ({public_id}): {e}")
        return False


def eliminar_carpeta_cloudinary(folder_prefix: str) -> None:
    """Elimina todos los audios bajo una carpeta/prefijo en Cloudinary (ideal al borrar una historia)."""
    prefijo = folder_prefix.strip("/")
    if not prefijo:
        return
    try:
        cloudinary.api.delete_resources_by_prefix(
            f"{prefijo}/", resource_type="video"
        )
        try:
            cloudinary.api.delete_folder(prefijo)
        except Exception:
            pass
    except Exception as e:
        print(f"Aviso: No se pudo limpiar carpeta en Cloudinary ({prefijo}): {e}")


async def generar_audio(texto, nombre_archivo, voz=None, idioma="en", retries=3):
    try:
        if not texto or len(texto.strip()) == 0:
            return

        # Si no se pasó voz explícita, usar la voz configurada para el idioma
        if not voz or voz == VOCAL_TTS:
            cfg = get_language_config(idioma)
            voz_elegida = cfg.get("tts_voz", VOCAL_TTS) if idioma == "pt" else voz or VOCAL_TTS
        else:
            voz_elegida = voz

        async with audio_sem:
            for intento in range(retries):
                try:
                    comunicacion = edge_tts.Communicate(texto, voz_elegida)
                    await comunicacion.save(nombre_archivo)
                    if os.path.exists(nombre_archivo) and os.path.getsize(nombre_archivo) > 0:
                        return
                except Exception as e:
                    if intento == retries - 1:
                        raise e
                    await asyncio.sleep(1)
    except Exception as e:
        print(f"Aviso: Fallo generando audio: {str(e)}")
        if os.path.exists(nombre_archivo):
            try:
                os.remove(nombre_archivo)
            except:
                pass

ANKI_CONNECT_URL = (
    os.getenv("ANKI_CONNECT_URL", "http://127.0.0.1:8765").strip().rstrip("/")
    or "http://127.0.0.1:8765"
)
ANKI_CONNECT_API_KEY = os.getenv("ANKI_CONNECT_API_KEY", "").strip()
ANKI_CONNECT_OWNER_EMAIL = os.getenv("ANKI_CONNECT_OWNER_EMAIL", "").strip().lower()


def es_dueno_anki_remoto(user_id: str | None) -> bool:
    """Verifica si el usuario autenticado puede usar el AnkiConnect remoto configurado."""
    if not ANKI_CONNECT_OWNER_EMAIL:
        return True
    return str(user_id or "").strip().lower() == ANKI_CONNECT_OWNER_EMAIL


def request_anki(action, **params):
    payload = {"action": action, "version": 6, "params": params}
    if ANKI_CONNECT_API_KEY and action != "requestPermission":
        payload["key"] = ANKI_CONNECT_API_KEY
    return payload


def invoke_anki(action, timeout=15, **params):
    request_json = json.dumps(request_anki(action, **params)).encode("utf-8")
    req = urllib.request.Request(
        ANKI_CONNECT_URL,
        data=request_json,
        headers={
            "Content-Type": "application/json",
            "ngrok-skip-browser-warning": "true",
            "User-Agent": "TutorIA/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        response = json.load(resp)
    if response.get("error") is not None:
        raise Exception(response["error"])
    return response.get("result")


def ping_anki_remoto(timeout=2.5) -> bool:
    """Comprueba si AnkiConnect (local o vía túnel ngrok) está en línea."""
    try:
        res = invoke_anki("version", timeout=timeout)
        return res is not None
    except Exception:
        return False