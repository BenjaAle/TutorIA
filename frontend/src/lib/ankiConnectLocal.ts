const ANKI_LOCAL_URL = "http://127.0.0.1:8765";

export interface AnkiModelPayload {
  modelName: string;
  inOrderFields: string[];
  css: string;
  cardTemplates: Array<{
    Name: string;
    Front: string;
    Back: string;
  }>;
}

export interface AnkiNotaPayload {
  deckName: string;
  modelName: string;
  fields: Record<string, string>;
  tags: string[];
  altFields?: Record<string, string> | null;
}

export interface AnkiPaquetePreparado {
  model: AnkiModelPayload;
  decks: string[];
  media: Array<{ filename: string; data: string }>;
  notas: AnkiNotaPayload[];
  cloze_inserts: Array<Record<string, unknown>>;
  anki_api_key?: string;
}

async function invokeAnkiLocal<T = unknown>(
  action: string,
  params: Record<string, unknown> = {},
  apiKey?: string,
  timeoutMs = 15000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const payload: Record<string, unknown> = {
      action,
      version: 6,
      params,
    };
    if (apiKey && action !== "requestPermission") {
      payload.key = apiKey;
    }

    const res = await fetch(ANKI_LOCAL_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`AnkiConnect HTTP ${res.status}`);
    }
    const data = await res.json();
    if (data.error) {
      throw new Error(String(data.error));
    }
    return data.result as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Comprueba rápidamente si Anki Desktop + AnkiConnect están abiertos en este mismo PC
 * y permiten peticiones desde el origen actual (webCorsOriginList).
 */
export async function pingAnkiLocal(timeoutMs = 700): Promise<boolean> {
  try {
    const res = await invokeAnkiLocal<{ permission?: string }>(
      "requestPermission",
      {},
      undefined,
      timeoutMs,
    );
    return res?.permission === "granted";
  } catch {
    return false;
  }
}

/**
 * Inyecta directamente el paquete preparado por el backend en el Anki local del PC
 * (modelo, submazos, audios/imágenes en base64, notas con fallback de duplicados y sync).
 */
export async function inyectarEnAnkiLocal(
  paquete: AnkiPaquetePreparado,
): Promise<number> {
  const apiKey = (paquete.anki_api_key || "").trim() || undefined;

  // 1. Asegurar tipo de nota TutorIA_Vocabulario (o actualizar plantillas si ya existe)
  const modelosExistentes =
    (await invokeAnkiLocal<string[]>("modelNames", {}, apiKey)) || [];
  const { model } = paquete;

  if (!modelosExistentes.includes(model.modelName)) {
    await invokeAnkiLocal(
      "createModel",
      {
        modelName: model.modelName,
        inOrderFields: model.inOrderFields,
        css: model.css,
        isCloze: false,
        cardTemplates: model.cardTemplates,
      },
      apiKey,
    );
  } else {
    try {
      const templatesMap: Record<string, { Front: string; Back: string }> = {};
      for (const tpl of model.cardTemplates) {
        templatesMap[tpl.Name] = { Front: tpl.Front, Back: tpl.Back };
      }
      await invokeAnkiLocal(
        "updateModelTemplates",
        { model: { name: model.modelName, templates: templatesMap } },
        apiKey,
      );
      await invokeAnkiLocal(
        "updateModelStyling",
        { model: { name: model.modelName, css: model.css } },
        apiKey,
      );
    } catch {
      // No bloquear si el modelo ya está sincronizado
    }
  }

  // 2. Crear submazos destino
  for (const deckName of paquete.decks) {
    try {
      await invokeAnkiLocal("createDeck", { deck: deckName }, apiKey);
    } catch {
      // Ignorar si ya existe
    }
  }

  // 3. Guardar imágenes y audios MP3 en la colección de medios local de Anki
  for (const media of paquete.media) {
    try {
      await invokeAnkiLocal(
        "storeMediaFile",
        { filename: media.filename, data: media.data },
        apiKey,
      );
    } catch (err) {
      console.warn(`Error guardando media local (${media.filename}):`, err);
    }
  }

  // 4. Insertar notas (con fallback a frase_contexto si está duplicada)
  let agregadas = 0;
  for (const nota of paquete.notas) {
    try {
      await invokeAnkiLocal(
        "addNote",
        {
          note: {
            deckName: nota.deckName,
            modelName: nota.modelName,
            fields: nota.fields,
            options: { allowDuplicate: false },
            tags: nota.tags,
          },
        },
        apiKey,
      );
      agregadas += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (nota.altFields && msg.toLowerCase().includes("duplicate")) {
        try {
          await invokeAnkiLocal(
            "addNote",
            {
              note: {
                deckName: nota.deckName,
                modelName: nota.modelName,
                fields: nota.altFields,
                options: { allowDuplicate: false },
                tags: ["generado_por_ia_python", "frase_contexto"],
              },
            },
            apiKey,
          );
          agregadas += 1;
        } catch {
          // Ignorar si la variante también existe
        }
      }
    }
  }

  // 5. Sincronizar con AnkiWeb
  try {
    await invokeAnkiLocal("sync", {}, apiKey, 20000);
  } catch {
    // Sync opcional (puede fallar si el usuario no tiene AnkiWeb configurado)
  }

  return agregadas;
}
