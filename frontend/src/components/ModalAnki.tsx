import { useState, useEffect, useRef } from "react";
import {
  AlertTriangle,
  EyeOff,
  Keyboard,
  Pencil,
  Puzzle,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/field";

// Subcomponentes y tipos modulares
import {
  type CartaAnki,
  type EjemploCarta,
  type PexelsFoto,
  CATEGORIAS_VALIDAS,
  NIVELES_CEFR,
  extraerPalabraEscritura,
  normalizarEjemplos,
  separarPalabraEIpa,
} from "./anki/types";
import ClozeWordSelector from "./anki/ClozeWordSelector";
import AnkiCardPreview from "./anki/AnkiCardPreview";
import AnkiImagePicker from "./anki/AnkiImagePicker";
import { useLanguage } from "../context/LanguageContext";
import {
  type AnkiPaquetePreparado,
  inyectarEnAnkiLocal,
  pingAnkiLocal,
} from "../lib/ankiConnectLocal";

// Re-exportar tipos y utilidades para compatibilidad total en todo el proyecto
export type { CartaAnki, EjemploCarta, PexelsFoto };
export { CATEGORIAS_VALIDAS, NIVELES_CEFR, normalizarEjemplos };
export { ClozeWordSelector, AnkiCardPreview, AnkiImagePicker };

// Propiedades que el modal recibe
export interface ModalAnkiProps {
  isOpen: boolean; // ¿El modal está visible u oculto?
  onClose: () => void; // Función para cerrar el modal
  cartasIniciales: CartaAnki[]; // Las cartas propuestas
  chatId: number; // El ID del chat o historia (0 si es de selección libre)
  onSuccess?: (cartasInyectadas: CartaAnki[]) => void; // Acción opcional al terminar con éxito
  origen?: "chat" | "historia" | "cloze" | "speaking"; // De dónde proviene
}

export default function ModalAnki({
  isOpen,
  onClose,
  cartasIniciales,
  chatId,
  onSuccess,
  origen,
}: ModalAnkiProps) {
  const { language, langConfig } = useLanguage();
  // Estado local para manejar las cartas mientras el usuario las edita o borra
  const [cartas, setCartas] = useState<CartaAnki[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [injectedLoading, setInjectedLoading] = useState(false);
  const [savingTutoria, setSavingTutoria] = useState(false);
  const [tambienEnviarAnki, setTambienEnviarAnki] = useState<boolean>(
    () => localStorage.getItem("tutoria_modal_tambien_anki") !== "false",
  );
  const [lastSubmitTarget, setLastSubmitTarget] = useState<"tutoria" | "anki">(
    "tutoria",
  );
  const [sent, setSent] = useState(false);
  const [sentMode, setSentMode] = useState<
    | "tutoria"
    | "ambos_local"
    | "ambos_remote"
    | "ambos_apkg"
    | "local"
    | "remote"
    | "apkg_fallback"
    | "apkg_manual"
  >("tutoria");
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ocultarEjemplos, setOcultarEjemplos] = useState(true);
  const [imageError, setImageError] = useState<{
    index: number;
    termino: string;
    mensaje: string;
  } | null>(null);

  // Cache y estado de búsqueda de imágenes Pexels
  const [pexelsCache, setPexelsCache] = useState<Record<string, PexelsFoto[]>>(
    {},
  );
  const [buscandoFotos, setBuscandoFotos] = useState(false);

  // Cuando se abre el modal o cambian las cartas iniciales, cargamos esas cartas al estado
  useEffect(() => {
    setCartas(
      cartasIniciales.map((c) => {
        const ejemplosNorm = normalizarEjemplos(c);
        const { palabra: frenteLimpio, ipa: ipaLegacy } = separarPalabraEIpa(
          c.frente,
        );
        const ipaFinal = (c.ipa || "").trim().replace(/^\(|\)$/g, "").trim() || ipaLegacy;
        return {
          ...c,
          frente: frenteLimpio,
          ipa: ipaFinal,
          categoria:
            c.categoria || (origen === "speaking" ? "Speaking" : "Vocabulario"),
          ejemplos: ejemplosNorm,
          ejemplo_ingles: ejemplosNorm.map((e) => e.en).join(" | "),
          ejemplo_espanol: ejemplosNorm.map((e) => e.es).join(" | "),
          reverso: (c.reverso || "").replace(/<br\s*\/?>/gi, "\n"),
          observacion: (c.observacion || "").replace(/<br\s*\/?>/gi, "\n"),
          incluir_cloze: false,
          ejemplos_cloze: ejemplosNorm.map(() => false),
          incluir_escritura: false,
          palabra_escritura:
            c.palabra_escritura || extraerPalabraEscritura(frenteLimpio),
          nivel_cefr: c.nivel_cefr || "B1",
          sin_imagen: c.sin_imagen ?? false,
          url_imagen: c.url_imagen || "",
        };
      }),
    );
    setCurrentIndex(0);
    setSent(false);
    setOcultarEjemplos(true);
    setImageError(null);
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, [cartasIniciales, isOpen, origen]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const handleFieldChange = (campo: keyof CartaAnki, valor: any) => {
    setCartas((prev) =>
      prev.map((carta, i) => {
        if (i !== currentIndex) return carta;
        if (campo === "frente") {
          const prevAuto = extraerPalabraEscritura(carta.frente);
          const actualEscritura = (carta.palabra_escritura || "").trim();
          const debeSincronizar =
            !actualEscritura || actualEscritura === prevAuto;
          return {
            ...carta,
            frente: valor,
            ...(debeSincronizar
              ? { palabra_escritura: extraerPalabraEscritura(valor) }
              : {}),
          };
        }
        return { ...carta, [campo]: valor };
      }),
    );
  };

  const handleToggleEscrituraTodas = (activar: boolean) => {
    setCartas((prev) =>
      prev.map((c) => ({
        ...c,
        incluir_escritura: activar,
        palabra_escritura:
          c.palabra_escritura || extraerPalabraEscritura(c.frente),
      })),
    );
  };

  const currentTermino = cartas[currentIndex]?.termino_imagen?.trim() || "";
  const currentSinImagen = Boolean(cartas[currentIndex]?.sin_imagen);
  const currentCacheKey = currentTermino.toLowerCase();
  const fotosDisponibles = pexelsCache[currentCacheKey] || [];

  const buscarFotosPexels = async (termino: string, forzar = false) => {
    const query = (termino || "").trim();
    if (!query) return;

    const cacheKey = query.toLowerCase();
    if (!forzar && pexelsCache[cacheKey]) {
      const cached = pexelsCache[cacheKey];
      if (cached.length > 0) {
        setCartas((prev) =>
          prev.map((c, idx) =>
            idx === currentIndex && !c.url_imagen && !c.sin_imagen
              ? { ...c, url_imagen: cached[0].medium }
              : c,
          ),
        );
      }
      return;
    }

    setBuscandoFotos(true);
    try {
      const res = await fetch(
        `/api/pexels/buscar?query=${encodeURIComponent(query)}&per_page=8`,
      );
      if (res.ok) {
        const data = await res.json();
        const fotos: PexelsFoto[] = data.fotos || [];
        setPexelsCache((prev) => ({ ...prev, [cacheKey]: fotos }));

        if (fotos.length > 0) {
          setCartas((prev) =>
            prev.map((c, idx) => {
              if (idx === currentIndex) {
                return {
                  ...c,
                  url_imagen: fotos[0].medium,
                  sin_imagen: false,
                };
              }
              return c;
            }),
          );
          setImageError(null);
        }
      }
    } catch (e) {
      console.error("Error buscando fotos en Pexels:", e);
    } finally {
      setBuscandoFotos(false);
    }
  };

  // Disparar búsqueda automática de Pexels si la carta actual no tiene foto cargada
  useEffect(() => {
    if (!isOpen || !currentTermino || currentSinImagen) return;
    if (cartas[currentIndex]?.url_imagen) return;

    const timer = setTimeout(() => {
      buscarFotosPexels(currentTermino);
    }, 400);

    return () => clearTimeout(timer);
  }, [currentIndex, currentTermino, currentSinImagen, isOpen]);

  const handleExampleFieldChange = (
    exampleIndex: number,
    field: "en" | "es" | "ipa" | "palabra_oculta",
    value: string,
  ) => {
    setCartas((prev) =>
      prev.map((carta, i) => {
        if (i !== currentIndex) return carta;
        const ejemplos = [...(carta.ejemplos || [])];
        while (ejemplos.length <= exampleIndex) {
          ejemplos.push({ en: "", es: "", ipa: "", palabra_oculta: "" });
        }

        // Estándar estricto sin corchetes (salvo IPA fonético)
        const valLimpia =
          field === "ipa" ? value : value.replace(/\[|\]/g, "");
        if (field === "en" && (value.includes("[") || value.includes("]"))) {
          const match = value.match(/\[(.*?)\]/);
          if (match && match[1]) {
            ejemplos[exampleIndex].palabra_oculta = match[1].trim();
          }
        }

        ejemplos[exampleIndex] = {
          ...ejemplos[exampleIndex],
          [field]: valLimpia,
        };

        return {
          ...carta,
          ejemplos,
          ejemplo_ingles: ejemplos.map((e) => e.en).join(" | "),
          ejemplo_espanol: ejemplos.map((e) => e.es).join(" | "),
        };
      }),
    );
  };

  const handleExampleClozeToggle = (exampleIndex: number, valor: boolean) => {
    const card = cartas[currentIndex];
    if (!card) return;
    const currentCloze = [...(card.ejemplos_cloze || [])];
    while (currentCloze.length <= exampleIndex) {
      currentCloze.push(false);
    }
    currentCloze[exampleIndex] = valor;

    const ejemplos = [...(card.ejemplos || [])];
    while (ejemplos.length <= exampleIndex) {
      ejemplos.push({ en: "", es: "", ipa: "", palabra_oculta: "" });
    }

    // Si se activa Cloze y no hay palabra_oculta, intentar deducir cuál palabra de la oración coincide con el frente
    if (valor && !ejemplos[exampleIndex]?.palabra_oculta) {
      const oracion = ejemplos[exampleIndex]?.en || "";
      const palabraBase = (card.frente || "")
        .replace(/\(.*?\)/g, "")
        .replace(/\*+/g, "")
        .trim();
      if (palabraBase) {
        const escaped = palabraBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const regex = new RegExp(`\\b(${escaped}\\w*)\\b`, "i");
        const match = oracion.match(regex);
        if (match) {
          ejemplos[exampleIndex] = {
            ...ejemplos[exampleIndex],
            palabra_oculta: match[1],
          };
        }
      }
    }

    setCartas((prev) =>
      prev.map((c, i) =>
        i === currentIndex
          ? {
              ...c,
              ejemplos,
              ejemplos_cloze: currentCloze,
              ejemplo_ingles: ejemplos.map((e) => e.en).join(" | "),
              ejemplo_espanol: ejemplos.map((e) => e.es).join(" | "),
            }
          : c,
      ),
    );
  };

  const handleAddExample = () => {
    setCartas((prev) =>
      prev.map((carta, i) => {
        if (i !== currentIndex) return carta;
        const ejemplos = [
          ...(carta.ejemplos || []),
          { en: "", es: "", ipa: "", palabra_oculta: "" },
        ];
        return {
          ...carta,
          ejemplos,
          ejemplo_ingles: ejemplos.map((e) => e.en).join(" | "),
          ejemplo_espanol: ejemplos.map((e) => e.es).join(" | "),
        };
      }),
    );
  };

  const handleRemoveExample = (exampleIndex: number) => {
    setCartas((prev) =>
      prev.map((carta, i) => {
        if (i !== currentIndex) return carta;
        const ejemplos = (carta.ejemplos || []).filter(
          (_, idx) => idx !== exampleIndex,
        );
        const cloze = (carta.ejemplos_cloze || []).filter(
          (_, idx) => idx !== exampleIndex,
        );
        return {
          ...carta,
          ejemplos:
            ejemplos.length > 0
              ? ejemplos
              : [{ en: "", es: "", ipa: "", palabra_oculta: "" }],
          ejemplos_cloze: cloze,
          ejemplo_ingles: ejemplos.map((e) => e.en).join(" | "),
          ejemplo_espanol: ejemplos.map((e) => e.es).join(" | "),
        };
      }),
    );
  };

  const handleEliminarCarta = () => {
    setCartas((prev) => {
      const newCartas = prev.filter((_, i) => i !== currentIndex);
      if (currentIndex >= newCartas.length && currentIndex > 0) {
        setCurrentIndex(newCartas.length - 1);
      }
      return newCartas;
    });
  };

  const handleCerrar = (next: boolean) => {
    if (next === false) {
      if (injectedLoading) {
        alert("Por favor espera a que termine la inyección.");
        return;
      }
      if (cartas.length > 0 && !sent) {
        const confirmar = window.confirm(
          "⚠️ ¿Estás seguro de cerrar? Se perderán las cartas no guardadas.",
        );
        if (!confirmar) return;
      }
      onClose();
    }
  };

  const guardarVocabularioLocal = async () => {
    if (origen !== "historia" && origen !== "speaking") return;
    try {
      const palabrasNuevas = cartas.flatMap((c) => {
        const list: string[] = [];
        if (c.palabra_clave && c.palabra_clave.trim()) {
          list.push(c.palabra_clave.trim());
        }
        if (c.frente) {
          const limpio = c.frente.replace(/\(.*\)/g, "").trim();
          if (limpio) list.push(limpio);
        }
        return list;
      });
      if (palabrasNuevas.length > 0) {
        await fetch(`/api/vocabulario?idioma=${language}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ palabras: palabrasNuevas }),
        });
      }
    } catch (e) {
      console.error("Error BD local", e);
    }
  };

  const toggleTambienEnviarAnki = (checked: boolean) => {
    setTambienEnviarAnki(checked);
    localStorage.setItem("tutoria_modal_tambien_anki", String(checked));
  };

  const finalizarConExito = (
    modo:
      | "tutoria"
      | "ambos_local"
      | "ambos_remote"
      | "ambos_apkg"
      | "local"
      | "remote"
      | "apkg_fallback"
      | "apkg_manual",
  ) => {
    setSentMode(modo);
    setSent(true);
    if (onSuccess) onSuccess(cartas);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, modo === "apkg_fallback" || modo === "ambos_apkg" ? 2400 : 1900);
  };

  const ejecutarDescargaApkg = async (
    forzarSinImagen: boolean,
    omitirCloze = false,
  ): Promise<boolean> => {
    const cartasConIdioma = cartas.map((c) => ({
      ...c,
      idioma: c.idioma || language,
      ...(omitirCloze ? { incluir_cloze: false, ejemplos_cloze: [] } : {}),
    }));
    const res = await fetch(`/exportar_apkg?idioma=${language}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        cartas: cartasConIdioma,
        forzar_sin_imagen: forzarSinImagen,
        ocultar_ejemplos: ocultarEjemplos,
      }),
    });

    const contentType = res.headers.get("content-type") || "";
    if (!res.ok || contentType.includes("application/json")) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "No se pudo generar el archivo .apkg");
      return false;
    }

    const blob = await res.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `${langConfig.deckName}_${cartas.length}_cartas.apkg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
    return true;
  };

  const manejarErrorImagen = (data: Record<string, unknown>): boolean => {
    if (data.error === "IMAGEN_FALLIDA" || data.codigo === "IMAGEN_FALLIDA") {
      const errorIdx =
        typeof data.carta_index === "number" ? data.carta_index : currentIndex;
      setCurrentIndex(errorIdx);
      setImageError({
        index: errorIdx,
        termino:
          (typeof data.termino_imagen === "string" && data.termino_imagen) ||
          cartas[errorIdx]?.termino_imagen ||
          "",
        mensaje:
          (typeof data.mensaje === "string" && data.mensaje) ||
          "No se pudo encontrar o descargar una imagen para esta carta.",
      });
      return true;
    }
    return false;
  };

  // Núcleo reutilizable de la cascada de 3 niveles hacia Anki (PC local -> ngrok -> .apkg)
  const ejecutarEnvioAnkiCore = async (
    forzarSinImagen: boolean,
    omitirCloze: boolean,
  ): Promise<"local" | "remote" | "apkg_fallback" | "image_error" | "error"> => {
    const cartasConIdioma = cartas.map((c) => ({
      ...c,
      idioma: c.idioma || language,
      ...(omitirCloze ? { incluir_cloze: false, ejemplos_cloze: [] } : {}),
    }));
    const bodyPayload = JSON.stringify({
      chat_id: chatId,
      cartas: cartasConIdioma,
      forzar_sin_imagen: forzarSinImagen,
      ocultar_ejemplos: ocultarEjemplos,
    });

    // NIVEL 1: Intentar AnkiConnect directo en este mismo PC (127.0.0.1:8765)
    const ankiLocalActivo = await pingAnkiLocal(700);
    if (ankiLocalActivo) {
      try {
        const resPrep = await fetch(
          `/preparar_cartas_anki?idioma=${language}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: bodyPayload,
          },
        );
        const prepData = await resPrep.json().catch(() => ({}));
        if (manejarErrorImagen(prepData)) return "image_error";

        if (resPrep.ok && !prepData.error && Array.isArray(prepData.notas)) {
          await inyectarEnAnkiLocal(prepData as AnkiPaquetePreparado);
          if (!omitirCloze) {
            await fetch(`/confirmar_inyeccion_local?idioma=${language}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                chat_id: chatId,
                cloze_inserts: prepData.cloze_inserts || [],
              }),
            });
          }
          return "local";
        }
      } catch (errLocal) {
        console.warn(
          "Fallo inyección directa local, probando vía remota / fallback .apkg:",
          errLocal,
        );
      }
    }

    // NIVEL 2: Intentar AnkiConnect remoto vía backend (Render -> ngrok -> PC)
    const res = await fetch(`/inyectar_cartas?idioma=${language}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: bodyPayload,
    });

    const data = await res.json().catch(() => ({}));
    if (manejarErrorImagen(data)) return "image_error";

    // NIVEL 3: Si Anki no está disponible (PC apagado / Anki cerrado), caer automáticamente a .apkg
    if (
      data.error === "ANKI_NO_DISPONIBLE" ||
      data.codigo === "ANKI_NO_DISPONIBLE"
    ) {
      const okApkg = await ejecutarDescargaApkg(forzarSinImagen, omitirCloze);
      return okApkg ? "apkg_fallback" : "error";
    }

    if (
      !res.ok ||
      data.error ||
      (typeof data.mensaje === "string" &&
        data.mensaje.toLowerCase().includes("error"))
    ) {
      alert(data.error || data.mensaje || "Error de conexión con Anki");
      return "error";
    }

    return "remote";
  };

  // Guardar en TutorIA (y opcionalmente también enviar a Anki en 1 clic sin duplicar Cloze)
  const handleGuardarEnTutorIA = async (forzarSinImagen = false) => {
    if (cartas.length === 0) {
      alert("No hay cartas para guardar.");
      return;
    }
    setLastSubmitTarget("tutoria");
    setSavingTutoria(true);
    setImageError(null);
    try {
      const cartasConIdioma = cartas.map((c) => ({
        ...c,
        idioma: c.idioma || language,
      }));
      const res = await fetch(`/api/flashcards/guardar?idioma=${language}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          cartas: cartasConIdioma,
          forzar_sin_imagen: forzarSinImagen,
          ocultar_ejemplos: ocultarEjemplos,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (manejarErrorImagen(data)) return;

      if (!res.ok || data.error) {
        alert(data.error || "No se pudieron guardar las cartas en TutorIA.");
        return;
      }

      await guardarVocabularioLocal();

      if (tambienEnviarAnki) {
        const resAnki = await ejecutarEnvioAnkiCore(true, true);
        if (resAnki === "local") {
          finalizarConExito("ambos_local");
        } else if (resAnki === "remote") {
          finalizarConExito("ambos_remote");
        } else if (resAnki === "apkg_fallback") {
          finalizarConExito("ambos_apkg");
        } else {
          // Ya quedó guardada en TutorIA aunque Anki fallara
          finalizarConExito("tutoria");
        }
        return;
      }

      finalizarConExito("tutoria");
    } catch {
      alert("Error al conectar con TutorIA.");
    } finally {
      setSavingTutoria(false);
    }
  };

  // Botón "Solo Anki" (sin guardar en TutorIA)
  const handleConfirmarTodo = async (forzarSinImagen = false) => {
    if (cartas.length === 0) {
      alert("No hay cartas para enviar.");
      return;
    }
    setLastSubmitTarget("anki");
    setInjectedLoading(true);
    setImageError(null);
    try {
      const resultado = await ejecutarEnvioAnkiCore(forzarSinImagen, false);
      if (
        resultado === "local" ||
        resultado === "remote" ||
        resultado === "apkg_fallback"
      ) {
        await guardarVocabularioLocal();
        finalizarConExito(resultado);
      }
    } catch {
      alert("Error al conectar.");
    } finally {
      setInjectedLoading(false);
    }
  };

  if (!isOpen) return null;

  const card = cartas[currentIndex];
  if (!card && cartas.length === 0) {
    return (
      <Dialog open={isOpen} onOpenChange={handleCerrar}>
        <DialogContent className="p-6">
          <p className="text-center text-muted-foreground">No quedan cartas.</p>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleCerrar}>
      <DialogContent className="inset-0 top-0 left-0 translate-x-0 translate-y-0 w-screen max-w-none sm:max-w-none h-[100dvh] max-h-[100dvh] rounded-none border-0 ring-0 gap-0 md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-[calc(100%-2rem)] md:max-w-5xl md:h-[92dvh] md:max-h-[92dvh] md:rounded-lg md:border md:border-border md:shadow-lg bg-background flex flex-col p-0 overflow-hidden">
        <DialogHeader className="border-b border-border px-4 py-3 pr-11 md:px-6 md:py-4 shrink-0 bg-background z-10 gap-0.5 md:gap-2">
          <DialogTitle className="font-serif text-lg md:text-2xl font-semibold">
            Revisa tus cartas para Anki
          </DialogTitle>
          <DialogDescription className="text-xs md:text-sm">
            Revisa los campos antes de integrarlos al mazo.
          </DialogDescription>
        </DialogHeader>

        {/* Banner interactivo de Fallo de Imagen */}
        {imageError && (
          <div className="bg-amber-500/10 border-b border-amber-500/30 px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-100 animate-in fade-in duration-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="size-4.5 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-foreground">
                  No se pudo encontrar o descargar una imagen para esta carta
                </p>
                <p className="text-muted-foreground mt-0.5">
                  Término de búsqueda:{" "}
                  <span className="font-mono font-bold text-foreground">
                    "{imageError.termino}"
                  </span>{" "}
                  (Carta {imageError.index + 1} de {cartas.length}).
                  {currentIndex !== imageError.index ? (
                    <button
                      type="button"
                      onClick={() => setCurrentIndex(imageError.index)}
                      className="ml-1 underline font-semibold text-amber-600 dark:text-amber-400 hover:opacity-80"
                    >
                      Ir a la carta {imageError.index + 1} para editar
                    </button>
                  ) : (
                    " Modifica el término en el campo \"Imagen Pexels\" para reintentar o inyéctala sin imagen."
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="text-xs h-7 border-amber-500/40 hover:bg-amber-500/20"
                onClick={() =>
                  lastSubmitTarget === "tutoria"
                    ? handleGuardarEnTutorIA(true)
                    : handleConfirmarTodo(true)
                }
              >
                Continuar sin imagen
              </Button>
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto md:grid md:grid-cols-[1fr_1.1fr] md:overflow-hidden">
          {/* Separador notorio entre Vista Previa y Edición (solo móvil) */}
          <div
            className="md:hidden order-2 shrink-0 flex items-center gap-3 px-4 py-3 bg-slate-200/90 dark:bg-slate-900 border-y border-slate-300 dark:border-slate-700"
            aria-hidden="true"
          >
            <div className="h-px flex-1 bg-slate-400/70 dark:bg-slate-700" />
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              <Pencil className="size-3" />
              Editar carta
            </span>
            <div className="h-px flex-1 bg-slate-400/70 dark:bg-slate-700" />
          </div>

          {/* Formulario de edición (Columna derecha) */}
          <div className="space-y-5 p-4 pt-5 md:p-6 md:overflow-y-auto md:h-full order-3 md:order-2 bg-background">
            <div className="flex justify-between items-center pb-2.5 border-b border-border/60">
              <span className="text-sm font-semibold text-foreground inline-flex items-center gap-1.5">
                <Pencil className="size-3.5 text-primary hidden md:inline" aria-hidden="true" />
                Campos de la carta actual
              </span>
              <Button
                variant="ghost"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive px-2 h-7"
                onClick={handleEliminarCarta}
              >
                <Trash2 className="size-4 mr-1" />
                Descartar Carta
              </Button>
            </div>

            <div className="space-y-3">
              <div>
                <Label htmlFor="anki-front">Frente (Concepto)</Label>
                <Input
                  id="anki-front"
                  value={card?.frente || ""}
                  onChange={(e) => handleFieldChange("frente", e.target.value)}
                />
              </div>

              <div>
                <Label htmlFor="anki-ipa">Pronunciación (IPA)</Label>
                <Input
                  id="anki-ipa"
                  className="font-mono text-sm"
                  placeholder={
                    language === "pt" ? "/obɾiˈɡadu/" : "/ˌmɪs.ʌndərˈstʊd/"
                  }
                  value={card?.ipa || ""}
                  onChange={(e) => handleFieldChange("ipa", e.target.value)}
                />
              </div>

              {/* Switch opcional para generar Tarjeta 2 de escritura ({{type:PalabraEscritura}}) */}
              <div className="mt-2.5 rounded-lg border border-border/70 bg-muted/30 px-3 py-2 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <Keyboard
                      className="size-3.5 text-primary shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground leading-tight">
                        Incluir tarjeta de escritura
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(card?.incluir_escritura)}
                    aria-label="Incluir tarjeta de escritura"
                    onClick={() =>
                      handleFieldChange(
                        "incluir_escritura",
                        !card?.incluir_escritura,
                      )
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      card?.incluir_escritura
                        ? "bg-primary"
                        : "bg-muted-foreground/30"
                    }`}
                  >
                    <span
                      className={`pointer-events-none block size-4 rounded-full bg-background shadow-sm transition-transform ${
                        card?.incluir_escritura
                          ? "translate-x-4"
                          : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                {Boolean(card?.incluir_escritura) && (
                  <div className="pt-1.5 border-t border-border/50 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="anki-write-target"
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Texto que pedirá Anki:
                      </label>
                      {cartas.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleEscrituraTodas(
                              !cartas.every((c) => c.incluir_escritura),
                            )
                          }
                          className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                        >
                          {cartas.every((c) => c.incluir_escritura)
                            ? "Desactivar en todas"
                            : "Activar en todas"}
                        </button>
                      )}
                    </div>
                    <Input
                      id="anki-write-target"
                      value={card?.palabra_escritura || ""}
                      placeholder={extraerPalabraEscritura(card?.frente) || "Palabra a escribir..."}
                      onChange={(e) =>
                        handleFieldChange("palabra_escritura", e.target.value)
                      }
                      className="h-8 text-xs bg-background"
                    />
                  </div>
                )}
              </div>
            </div>

            <div>
              <Label htmlFor="anki-back">Reverso (Definición)</Label>
              <Textarea
                id="anki-back"
                value={card?.reverso || ""}
                onChange={(e) => handleFieldChange("reverso", e.target.value)}
                className="min-h-[75px] resize-y leading-relaxed"
                rows={3}
              />
            </div>

            <fieldset>
              <legend className="mb-3 text-xs font-medium text-muted-foreground flex items-center justify-between w-full">
                <span>
                  Frases de ejemplo{" "}
                  {/*
                  <span className="font-normal border rounded px-1 text-[10px] ml-1 bg-muted">
                    reverso
                  </span>
                  */}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-6 w-6 text-muted-foreground mr-1"
                  onClick={handleAddExample}
                  title="Añadir frase"
                >
                  +
                </Button>
              </legend>

              {/* Switch estilo spoiler Telegram para ocultar ejemplos en el idioma objetivo */}
              <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
                <div className="flex items-start gap-2 min-w-0">
                  <EyeOff
                    className="size-3.5 text-primary shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground leading-tight">
                      Ocultar ejemplos en {langConfig.name.toLowerCase()}
                    </p>
                    <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                      Muestra primero el español y revela el {langConfig.name.toLowerCase()} al hacer clic.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={ocultarEjemplos}
                  aria-label={`Ocultar ejemplos en ${langConfig.name.toLowerCase()}`}
                  onClick={() => setOcultarEjemplos((prev) => !prev)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    ocultarEjemplos ? "bg-primary" : "bg-muted-foreground/30"
                  }`}
                >
                  <span
                    className={`pointer-events-none block size-4 rounded-full bg-background shadow-sm transition-transform ${
                      ocultarEjemplos ? "translate-x-4" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-4">
                {(card?.ejemplos || []).map((ex, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[1.75rem_1fr] gap-x-2 gap-y-1.5 focus-within:ring-1 ring-border p-2 -mx-2 rounded-md transition-all relative group"
                  >
                    <span
                      className="pt-2 flex justify-center font-serif text-[11px] font-bold text-muted-foreground/50 border-r border-muted pr-1"
                      title={`Ejemplo ${i + 1}`}
                    >
                      {langConfig.label}
                    </span>
                    <Input
                      aria-label={`Ejemplo ${i + 1} en ${langConfig.name.toLowerCase()}`}
                      value={ex.en || ""}
                      placeholder={`Ejemplo en ${langConfig.name.toLowerCase()}...`}
                      className="h-8 shadow-none"
                      onChange={(e) =>
                        handleExampleFieldChange(i, "en", e.target.value)
                      }
                    />
                    <span className="pt-2 flex justify-center font-serif text-[11px] font-bold text-muted-foreground/50 border-r border-muted pr-1">
                      ES
                    </span>
                    <Input
                      aria-label={`Traducción ${i + 1} en español`}
                      value={ex.es || ""}
                      placeholder="Traducción en español..."
                      onChange={(e) =>
                        handleExampleFieldChange(i, "es", e.target.value)
                      }
                      className="bg-muted/30 text-muted-foreground h-8 shadow-none border-dashed border-t-0 focus-visible:border-solid focus-visible:border-t"
                    />
                    <span className="pt-2 flex justify-center font-mono text-[10px] font-bold text-muted-foreground/50 border-r border-muted pr-1">
                      IPA
                    </span>
                    <Input
                      aria-label={`Pronunciación IPA del ejemplo ${i + 1}`}
                      value={ex.ipa || ""}
                      placeholder="Transcripción IPA (opcional, se muestra al pulsar botón)..."
                      onChange={(e) =>
                        handleExampleFieldChange(i, "ipa", e.target.value)
                      }
                      className="bg-muted/20 text-muted-foreground font-mono text-xs h-7 shadow-none border-dashed border-t-0 focus-visible:border-solid focus-visible:border-t"
                    />

                    {/* Fila de controles Cloze y eliminación */}
                    <div className="col-span-2 pt-1 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs text-muted-foreground hover:text-foreground select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(card?.ejemplos_cloze?.[i])}
                            onChange={(e) =>
                              handleExampleClozeToggle(i, e.target.checked)
                            }
                            className="size-3.5 rounded border-border text-primary accent-primary cursor-pointer"
                          />
                          <Puzzle className="size-3 text-primary" />
                          <span className="text-[11px] font-medium">
                            Añadir a Cloze
                          </span>
                        </label>

                        {(card?.ejemplos || []).length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveExample(i)}
                            className="text-muted-foreground/60 hover:text-destructive text-xs p-1 rounded transition-colors cursor-pointer"
                            title="Eliminar este ejemplo"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Selector visual interactivo de palabra oculta para Cloze (sin corchetes y 100% por selección) */}
                      {Boolean(card?.ejemplos_cloze?.[i]) && (
                        <ClozeWordSelector
                          sentence={ex.en || ""}
                          palabraOculta={ex.palabra_oculta || ""}
                          translation={ex.es || ""}
                          onChange={(nuevaPalabra) =>
                            handleExampleFieldChange(
                              i,
                              "palabra_oculta",
                              nuevaPalabra,
                            )
                          }
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </fieldset>

            <div>
              <Label htmlFor="anki-obs">
                Observación / Notas de uso{" "}
                {/*
                <span className="font-normal border rounded px-1 text-[10px] ml-1 bg-muted">
                  reverso
                </span>
                */}
              </Label>
              <Textarea
                id="anki-obs"
                value={card?.observacion || ""}
                placeholder="Matices de contexto, diferencias con palabras similares, o aclaraciones..."
                onChange={(e) => handleFieldChange("observacion", e.target.value)}
                className="min-h-[70px] resize-y leading-relaxed text-sm"
                rows={2}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="anki-category">Categoría</Label>
                <Select
                  id="anki-category"
                  value={card?.categoria || (origen === "speaking" ? "Speaking" : "Vocabulario")}
                  onChange={(e) =>
                    handleFieldChange("categoria", e.target.value as any)
                  }
                >
                  {CATEGORIAS_VALIDAS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="anki-cefr">Nivel</Label>
                <Select
                  id="anki-cefr"
                  value={card?.nivel_cefr || "B1"}
                  onChange={(e) =>
                    handleFieldChange("nivel_cefr", e.target.value)
                  }
                >
                  {NIVELES_CEFR.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {/* Selector e Imagen Pexels (Subcomponente modular) */}
            <AnkiImagePicker
              card={card}
              currentIndex={currentIndex}
              imageError={imageError}
              fotosDisponibles={fotosDisponibles}
              buscandoFotos={buscandoFotos}
              onTerminoChange={(nuevoTermino) =>
                handleFieldChange("termino_imagen", nuevoTermino)
              }
              onBuscar={(termino, forzar) =>
                buscarFotosPexels(termino, forzar)
              }
              onToggleSinImagen={() => {
                const nuevoSinImg = !card?.sin_imagen;
                handleFieldChange("sin_imagen", nuevoSinImg);
                if (
                  !nuevoSinImg &&
                  !card?.url_imagen &&
                  fotosDisponibles.length > 0
                ) {
                  handleFieldChange(
                    "url_imagen",
                    fotosDisponibles[0].medium,
                  );
                }
              }}
              onSelectFoto={(foto) => {
                handleFieldChange("url_imagen", foto.medium);
                handleFieldChange("sin_imagen", false);
                setImageError(null);
              }}
            />
          </div>

          {/* Vista previa de la carta (Columna izquierda - Subcomponente modular) */}
          <AnkiCardPreview
            card={card}
            origen={origen}
            buscandoFotos={buscandoFotos}
            ocultarEjemplos={ocultarEjemplos}
            currentIndex={currentIndex}
            totalCartas={cartas.length}
            onPrev={() => setCurrentIndex((c) => c - 1)}
            onNext={() => setCurrentIndex((c) => c + 1)}
          />
        </div>

        <DialogFooter className="m-0 flex-col gap-2.5 sm:flex-row items-stretch sm:items-center rounded-none px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:py-3.5 sm:justify-between border-t border-border bg-background shrink-0 z-10">
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={tambienEnviarAnki}
                onChange={(e) => toggleTambienEnviarAnki(e.target.checked)}
                disabled={sent || injectedLoading || savingTutoria}
                className="size-4 rounded accent-primary cursor-pointer"
              />
              <span>También enviar a Anki</span>
            </label>
            <span className="text-[11px] text-muted-foreground hidden lg:inline">
              • Mazo: <span className="text-foreground">{langConfig.deckName}</span>
            </span>
          </div>

          <div className="flex gap-2 w-full sm:w-auto">
            <DialogClose
              render={
                <Button
                  variant="outline"
                  className="h-9 px-3 shrink-0"
                />
              }
            >
              {sent ? "Cerrar" : "Cancelar"}
            </DialogClose>
            <Button
              variant="secondary"
              className="h-9 px-3 flex-1 sm:flex-initial text-xs sm:text-sm"
              onClick={() => handleConfirmarTodo(false)}
              disabled={sent || injectedLoading || savingTutoria}
            >
              {injectedLoading ? "Enviando..." : "Solo Anki"}
            </Button>
            <Button
              className="h-9 px-3.5 sm:px-4 flex-1 sm:flex-initial text-xs sm:text-sm"
              onClick={() => handleGuardarEnTutorIA(false)}
              disabled={sent || injectedLoading || savingTutoria}
            >
              {savingTutoria
                ? tambienEnviarAnki
                  ? "Guardando en ambos..."
                  : "Guardando..."
                : tambienEnviarAnki
                  ? "Guardar en ambos"
                  : "Guardar en TutorIA"}
            </Button>
          </div>
        </DialogFooter>

        {/* Overlay de confirmación exitosa (cajita cuadrada verde con animación de tic) */}
        {sent && (
          <div
            role="status"
            aria-live="assertive"
            onClick={() => {
              if (closeTimerRef.current) {
                clearTimeout(closeTimerRef.current);
                closeTimerRef.current = null;
              }
              onClose();
            }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-background/75 backdrop-blur-xs p-4 cursor-pointer"
          >
            <div className="anki-success-card w-64 h-64 sm:w-72 sm:h-72 rounded-2xl border-2 border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/90 shadow-2xl flex flex-col items-center justify-center p-6 text-center gap-4">
              <div className="relative flex items-center justify-center">
                <span
                  className="anki-check-ring absolute inset-0 rounded-full border-2 border-emerald-400 opacity-0"
                  aria-hidden="true"
                />
                <div className="size-20 rounded-full bg-emerald-500/15 flex items-center justify-center">
                  <svg
                    viewBox="0 0 52 52"
                    className="size-16 text-emerald-600 dark:text-emerald-400"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle
                      className="anki-check-circle"
                      cx="26"
                      cy="26"
                      r="24"
                      stroke="currentColor"
                      strokeWidth="3"
                    />
                    <path
                      className="anki-check-mark"
                      d="M14.5 27.2 L22.2 34.8 L38 18.5"
                      stroke="currentColor"
                      strokeWidth="3.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </div>

              <div className="space-y-1">
                <p className="font-serif text-lg sm:text-xl font-bold text-emerald-900 dark:text-emerald-100 leading-snug">
                  {sentMode === "apkg_fallback" || sentMode === "apkg_manual"
                    ? "Archivo .apkg descargado"
                    : cartas.length === 1
                      ? "Carta añadida exitosamente"
                      : `${cartas.length} cartas añadidas exitosamente`}
                </p>
                <p className="text-xs font-medium text-emerald-700/80 dark:text-emerald-300/80">
                  {sentMode === "tutoria"
                    ? `TutorIA Flashcards • Mazo: ${langConfig.deckName}`
                    : sentMode === "ambos_local"
                      ? `TutorIA + Anki local • Mazo: ${langConfig.deckName}`
                      : sentMode === "ambos_remote"
                        ? `TutorIA + Anki vía PC • Mazo: ${langConfig.deckName}`
                        : sentMode === "ambos_apkg"
                          ? "Guardada en TutorIA + archivo .apkg descargado"
                          : sentMode === "apkg_fallback"
                            ? "Anki no estaba conectado — abre el archivo para importarlo"
                            : sentMode === "apkg_manual"
                              ? `Mazo: ${langConfig.deckName} • Abre el archivo para importarlo`
                              : sentMode === "local"
                                ? `Anki local • Mazo: ${langConfig.deckName}`
                                : `Anki vía PC • Mazo: ${langConfig.deckName}`}
                </p>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
