import json
import os

# Uso desde la raíz del proyecto (PowerShell):
#   .\backend\venv\Scripts\python.exe backend\static\historia_manual\texto_a_json.py
#
# Modos soportados automáticamente:
#   1) Modo combinado (ej. copiado de Musixmatch con traducción intercalada):
#      Pega las líneas alternadas (1: idioma objetivo, 2: español, 3: idioma objetivo, 4: español...)
#      en 'texto_combinado.txt'. El script las separa y vuelca en texto_en.txt y texto_es.txt.
#   2) Modo clásico:
#      Deja 'texto_combinado.txt' vacío y usa texto_en.txt + texto_es.txt + texto_ipa.txt.

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

TXT_EN = os.path.join(BASE_DIR, "texto_en.txt")
TXT_ES = os.path.join(BASE_DIR, "texto_es.txt")
TXT_IPA = os.path.join(BASE_DIR, "texto_ipa.txt")
TXT_COMBINADO = os.path.join(BASE_DIR, "texto_combinado.txt")
JSON_PATH = os.path.join(BASE_DIR, "historia_manual.json")


def verificar_crear_archivos():
    """Verifica si los archivos .txt existen. Si no, los crea en blanco."""
    archivos = [TXT_EN, TXT_ES, TXT_IPA, TXT_COMBINADO]
    creados = []
    for ruta in archivos:
        if not os.path.exists(ruta):
            with open(ruta, "w", encoding="utf-8") as f:
                f.write("")
            print(f"Se creó el archivo vacío: {os.path.basename(ruta)}")
            creados.append(ruta)
    return creados


def leer_lineas_no_vacias(ruta: str) -> list[str]:
    if not os.path.exists(ruta):
        return []
    with open(ruta, "r", encoding="utf-8") as f:
        return [linea.strip() for linea in f.readlines() if linea.strip()]


def texto_a_json():
    print("--- CONVERTIDOR DE TEXTO PLANO A JSON ---")

    verificar_crear_archivos()

    lineas_combinadas = leer_lineas_no_vacias(TXT_COMBINADO)
    lineas_en = leer_lineas_no_vacias(TXT_EN)
    lineas_es = leer_lineas_no_vacias(TXT_ES)
    lineas_ipa = leer_lineas_no_vacias(TXT_IPA)

    if not lineas_combinadas and not lineas_en:
        print("Los archivos de texto están vacíos.")
        print(
            "Pega el texto intercalado en 'texto_combinado.txt' (Musixmatch) "
            "o usa 'texto_en.txt' + 'texto_es.txt', y vuelve a ejecutar este script."
        )
        return

    # Modo 1: texto_combinado.txt (intercalado: línea impar = idioma objetivo, línea par = español)
    if lineas_combinadas:
        print(
            f"\n📄 Detectado 'texto_combinado.txt' ({len(lineas_combinadas)} líneas no vacías)."
        )
        if len(lineas_combinadas) % 2 != 0:
            print(
                "⚠️ ADVERTENCIA: 'texto_combinado.txt' tiene un número IMPAR de líneas. "
                "Revisa si sobró un encabezado o faltó alguna traducción."
            )

        lineas_en = [lineas_combinadas[i] for i in range(0, len(lineas_combinadas), 2)]
        lineas_es = [lineas_combinadas[i] for i in range(1, len(lineas_combinadas), 2)]

        # Guardar también separados en texto_en.txt y texto_es.txt para poder copiar fácil al generador de IPA
        with open(TXT_EN, "w", encoding="utf-8") as f:
            f.write("\n".join(lineas_en))
        with open(TXT_ES, "w", encoding="utf-8") as f:
            f.write("\n".join(lineas_es))

        print(
            f"✅ Separadas {len(lineas_en)} líneas en 'texto_en.txt' y {len(lineas_es)} en 'texto_es.txt'."
        )

        # Si todavía no pegaste el IPA, pausar aquí para que puedas copiar texto_en.txt al generador de IPA
        if not lineas_ipa:
            resp = input(
                "💡 'texto_ipa.txt' está vacío. Si quieres agregar IPA ahora, copia 'texto_en.txt', "
                "pega el resultado en 'texto_ipa.txt' y presiona Enter (o escribe 's' para seguir sin IPA): "
            ).strip().lower()
            if resp != "s":
                lineas_ipa = leer_lineas_no_vacias(TXT_IPA)

    nuevo_titulo = input("Escribe un título para la historia/canción: ").strip()
    if not nuevo_titulo:
        nuevo_titulo = "Historia Personalizada"

    tematica = input("Temática (Enter = Canción): ").strip() or "Canción"
    idioma = input("Idioma [en / pt] (Enter = en): ").strip().lower() or "en"
    if idioma not in ("en", "pt"):
        print(f"Idioma '{idioma}' no reconocido, usando 'en'.")
        idioma = "en"

    if len(lineas_en) != len(lineas_es) or (
        lineas_ipa and len(lineas_en) != len(lineas_ipa)
    ):
        print("\n⚠️ ADVERTENCIA: Los archivos no tienen la misma cantidad de líneas.")
        print(f"   Líneas en idioma objetivo: {len(lineas_en)}")
        print(f"   Líneas en español: {len(lineas_es)}")
        print(f"   Líneas en IPA: {len(lineas_ipa)}\n")

    lineas_formateadas = []
    for i in range(len(lineas_en)):
        texto_en = lineas_en[i]
        texto_es = lineas_es[i] if i < len(lineas_es) else ""
        texto_ipa = lineas_ipa[i] if i < len(lineas_ipa) else ""
        lineas_formateadas.append(
            {
                "en": texto_en,
                "es": texto_es,
                "ipa": texto_ipa,
            }
        )

    datos = {
        "titulo": nuevo_titulo,
        "tematica": tematica,
        "idioma": idioma,
        "lineas": lineas_formateadas,
    }

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, indent=2)

    print(
        f"\n✅ ¡Éxito! Se han procesado {len(lineas_formateadas)} líneas ({idioma.upper()})."
    )
    print("El archivo 'historia_manual.json' fue actualizado.")
    print("Ahora puedes ejecutar: ..\\..\\venv\\Scripts\\python.exe inyectar_historia.py")


if __name__ == "__main__":
    texto_a_json()
