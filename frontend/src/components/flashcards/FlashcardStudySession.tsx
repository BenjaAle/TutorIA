import { useState, useEffect, useCallback, useRef } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Keyboard,
  Loader2,
  Pencil,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/field";
import { cn } from "@/lib/utils";
import { NIVELES_CEFR } from "../anki/types";
import { useLanguage } from "../../context/LanguageContext";
import {
  type FlashcardData,
  type FlashcardSesionItem,
  reproducirAudioFlashcard,
  simularCorreccionEscritura,
} from "./types";
import FlashcardSpeakingPractice from "./FlashcardSpeakingPractice";
import KindleSelection from "../KindleSelection";
import ModalAnki, { type CartaAnki } from "../ModalAnki";

interface FlashcardStudySessionProps {
  categoria: string;
  itemsIniciales: FlashcardSesionItem[];
  onSalir: () => void;
  onEditarCarta: (fc: FlashcardData) => void;
  onEliminarCarta: (flashcardId: number) => Promise<void>;
}

const AUTOPLAY_STORAGE_KEY = "tutoria_flashcards_autoplay";

export default function FlashcardStudySession({
  categoria,
  itemsIniciales,
  onSalir,
  onEditarCarta,
  onEliminarCarta,
}: FlashcardStudySessionProps) {
  const { language, langConfig } = useLanguage();
  const [cola, setCola] = useState<FlashcardSesionItem[]>(itemsIniciales);
  const [completadas, setCompletadas] = useState(0);
  const [totalSesion, setTotalSesion] = useState(itemsIniciales.length);
  const [ultimoAviso, setUltimoAviso] = useState<{
    id: number;
    texto: string;
    tipo: "reencolada" | "graduada";
  } | null>(null);
  const avisoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mostrandoRespuesta, setMostrandoRespuesta] = useState(false);
  const [enviandoCalificacion, setEnviandoCalificacion] = useState(false);
  const [speakingOcupado, setSpeakingOcupado] = useState(false);

  // Estado para seleccionar palabras de los ejemplos y abrir + Anki
  const [generandoCartaEjemplo, setGenerandoCartaEjemplo] = useState(false);
  const [ankiModalEjemploOpen, setAnkiModalEjemploOpen] = useState(false);
  const [cartasEjemploPropuestas, setCartasEjemploPropuestas] = useState<
    CartaAnki[]
  >([]);
  const [palabrasAgregadasEjemplos, setPalabrasAgregadasEjemplos] = useState<
    string[]
  >([]);

  // Estado específico de ejemplos spoiler + IPA y modo escritura
  const [revealedExamples, setRevealedExamples] = useState<
    Record<number, boolean>
  >({});
  const [revealedIpas, setRevealedIpas] = useState<Record<number, boolean>>({});
  const [typedAttempt, setTypedAttempt] = useState("");
  const [autoplay, setAutoplay] = useState<boolean>(
    () => localStorage.getItem(AUTOPLAY_STORAGE_KEY) !== "false",
  );

  const inputRef = useRef<HTMLInputElement>(null);
  const itemActual = cola[0] || null;

  // Sincronizar si el usuario editó la carta actual desde el modal externo
  useEffect(() => {
    setCola((prev) =>
      prev.map((item) => {
        const actualizado = itemsIniciales.find(
          (i) => i.flashcard_id === item.flashcard_id,
        );
        return actualizado
          ? { ...item, flashcard: actualizado.flashcard }
          : item;
      }),
    );
  }, [itemsIniciales]);

  // Resetear estado visual al cambiar de tarjeta
  useEffect(() => {
    setMostrandoRespuesta(false);
    setRevealedExamples({});
    setRevealedIpas({});
    setTypedAttempt("");
    setPalabrasAgregadasEjemplos([]);

    if (!itemActual) return;
    if (autoplay) {
      reproducirAudioFlashcard(
        itemActual.flashcard.audio_frente_url,
        itemActual.flashcard.frente,
        langConfig.locale,
      );
    }
    if (itemActual.tipo_tarjeta === "escritura") {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [itemActual?.estado_id, itemActual?.reps, autoplay, langConfig.locale]);

  const mostrarToastAviso = useCallback(
    (texto: string, tipo: "reencolada" | "graduada") => {
      if (avisoTimerRef.current) clearTimeout(avisoTimerRef.current);
      setUltimoAviso({ id: Date.now(), texto, tipo });
      avisoTimerRef.current = setTimeout(() => {
        setUltimoAviso(null);
        avisoTimerRef.current = null;
      }, 2200);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (avisoTimerRef.current) clearTimeout(avisoTimerRef.current);
    };
  }, []);

  const toggleAutoplay = () => {
    setAutoplay((prev) => {
      const next = !prev;
      localStorage.setItem(AUTOPLAY_STORAGE_KEY, String(next));
      return next;
    });
  };

  const toggleRevealExample = (idx: number) => {
    setRevealedExamples((prev) => {
      const nextVal = !prev[idx];
      if (!nextVal) {
        setRevealedIpas((pIpa) => ({ ...pIpa, [idx]: false }));
      }
      return { ...prev, [idx]: nextVal };
    });
  };

  const calificar = useCallback(
    async (rating: 1 | 2 | 3 | 4) => {
      if (!itemActual || enviandoCalificacion) return;
      setEnviandoCalificacion(true);
      try {
        const res = await fetch(
          `/api/flashcards/estado/${itemActual.estado_id}/repasar`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rating, bury_siblings: true }),
          },
        );
        const data = await res.json().catch(() => ({}));

        const reencolar = Boolean(res.ok && data.reencolar_en_sesion);
        const intervaloTxt =
          typeof data.intervalo_texto === "string"
            ? data.intervalo_texto
            : itemActual.preview_intervalos[String(rating)] || "";

        if (reencolar) {
          const reencolada: FlashcardSesionItem = {
            ...itemActual,
            estado: data.estado || itemActual.estado,
            reps: data.reps ?? itemActual.reps + 1,
            lapses: data.lapses ?? itemActual.lapses,
            due_at: data.due_at || itemActual.due_at,
            preview_intervalos:
              data.preview_intervalos || itemActual.preview_intervalos,
          };
          setCola((prev) => {
            const [, ...resto] = prev;
            const pos = Math.min(resto.length, 3);
            const nuevaCola = [...resto];
            nuevaCola.splice(pos, 0, reencolada);
            return nuevaCola;
          });
          mostrarToastAviso(
            `↻ En aprendizaje (${intervaloTxt}) · volverá en esta sesión`,
            "reencolada",
          );
        } else {
          setCola((prev) => prev.slice(1));
          setCompletadas((c) => c + 1);
          mostrarToastAviso(
            `✓ Graduada · próximo repaso en ${intervaloTxt}`,
            "graduada",
          );
        }
      } catch (err) {
        console.error("Error registrando repaso FSRS:", err);
      } finally {
        setEnviandoCalificacion(false);
      }
    },
    [itemActual, enviandoCalificacion, mostrarToastAviso],
  );

  const abrirAnkiDesdeEjemplo = async (
    palabra: string,
    contexto: string,
    traduccionContexto: string = "",
  ) => {
    if (generandoCartaEjemplo) return;
    setGenerandoCartaEjemplo(true);
    try {
      const res = await fetch(`/proponer_carta_unica?idioma=${language}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          palabra,
          contexto,
          traduccion_contexto: traduccionContexto,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error || !data.cartas?.length) {
        alert(data.error || "No se pudo generar la propuesta de carta con IA.");
        return;
      }
      setCartasEjemploPropuestas(data.cartas);
      setAnkiModalEjemploOpen(true);
    } catch {
      alert("Error de conexión al proponer la carta.");
    } finally {
      setGenerandoCartaEjemplo(false);
    }
  };

  const resaltarPalabrasEnEjemplo = (texto: string) => {
    const escapado = texto
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    if (palabrasAgregadasEjemplos.length === 0) return escapado;

    const ordenadas = [...palabrasAgregadasEjemplos]
      .filter((p) => p.trim().length >= 2)
      .sort((a, b) => b.length - a.length);
    if (ordenadas.length === 0) return escapado;

    const patron = ordenadas
      .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    return escapado.replace(
      new RegExp(`(${patron})`, "gi"),
      '<mark class="bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 px-1 rounded">$1</mark>',
    );
  };

  // Atajos de teclado en PC (Espacio = mostrar respuesta, 1/2/3/4 = calificar, R = repetir audio)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        !itemActual ||
        speakingOcupado ||
        generandoCartaEjemplo ||
        ankiModalEjemploOpen
      )
        return;
      const target = e.target as HTMLElement | null;
      const enInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (enInput) return;

      if (e.code === "Space" && !mostrandoRespuesta) {
        e.preventDefault();
        setMostrandoRespuesta(true);
      } else if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        reproducirAudioFlashcard(
          itemActual.flashcard.audio_frente_url,
          itemActual.flashcard.frente,
          langConfig.locale,
        );
      } else if (mostrandoRespuesta && !enviandoCalificacion) {
        if (e.key === "1") calificar(1);
        else if (e.key === "2") calificar(2);
        else if (e.key === "3") calificar(3);
        else if (e.key === "4") calificar(4);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    itemActual,
    speakingOcupado,
    generandoCartaEjemplo,
    ankiModalEjemploOpen,
    mostrandoRespuesta,
    enviandoCalificacion,
    calificar,
    langConfig.locale,
  ]);

  // Pantalla de sesión terminada
  if (!itemActual) {
    return (
      <div className="max-w-lg mx-auto py-12 px-4 text-center space-y-5">
        <div className="mx-auto size-16 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
          <CheckCircle2 className="size-9" />
        </div>
        <div className="space-y-1.5">
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-foreground">
            ¡Sesión completada!
          </h2>
          <p className="text-sm text-muted-foreground">
            Repasaste {completadas}{" "}
            {completadas === 1 ? "tarjeta" : "tarjetas"}
            {categoria ? ` en ${categoria}` : ` en ${langConfig.deckName}`}.
            FSRS ya programó tus próximos repasos.
          </p>
        </div>
        <Button size="lg" onClick={onSalir} className="gap-2">
          <ArrowLeft className="size-4" />
          Volver a los mazos
        </Button>
      </div>
    );
  }

  const fc = itemActual.flashcard;
  const esEscritura = itemActual.tipo_tarjeta === "escritura";
  const objetivoEscritura = (fc.palabra_escritura || fc.frente || "").trim();
  const diffEscritura =
    esEscritura && mostrandoRespuesta
      ? simularCorreccionEscritura(typedAttempt, objetivoEscritura)
      : null;

  const cefr =
    NIVELES_CEFR.find((n) => n.id === (fc.nivel_cefr || "B1")) ||
    NIVELES_CEFR[2];

  const progresoPct =
    totalSesion > 0
      ? Math.min(100, Math.round((completadas / totalSesion) * 100))
      : 0;

  const renderEjemplos = () => {
    if (!fc.ejemplos || fc.ejemplos.length === 0) return null;
    return (
      <div className="space-y-2 text-left pt-2">
        {generandoCartaEjemplo && (
          <div className="flex items-center gap-1.5 text-xs text-primary font-medium px-1">
            <Loader2 className="size-3.5 animate-spin" />
            <span>Generando carta desde el ejemplo...</span>
          </div>
        )}
        {fc.ejemplos.map((ex, idx) => {
          const textoTarget = (ex.en || "").trim();
          const textoEs = (ex.es || "").trim();
          const textoIpa = (ex.ipa || "").trim();
          const usarSpoiler = Boolean(fc.ocultar_ejemplos) && Boolean(textoEs);
          const revelado = Boolean(revealedExamples[idx]);
          const ipaAbierto = Boolean(revealedIpas[idx]);
          const mostrarBotonIpa = Boolean(textoIpa) && (!usarSpoiler || revelado);

          const audioBtn = textoTarget ? (
            <button
              type="button"
              onClick={() =>
                reproducirAudioFlashcard(
                  ex.audio_url,
                  textoTarget,
                  langConfig.locale,
                )
              }
              className="inline-flex items-center justify-center size-8 shrink-0 rounded-full bg-muted hover:bg-muted/80 text-primary transition-colors cursor-pointer"
              title="Escuchar ejemplo"
              aria-label="Escuchar ejemplo"
            >
              <Volume2 className="size-4" />
            </button>
          ) : null;

          const ipaBlock = mostrarBotonIpa ? (
            <div className="pt-0.5 space-y-1">
              <button
                type="button"
                onClick={() =>
                  setRevealedIpas((prev) => ({ ...prev, [idx]: !prev[idx] }))
                }
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                aria-expanded={ipaAbierto}
              >
                <span>🗣️ IPA</span>
              </button>
              {ipaAbierto && (
                <p className="font-mono text-xs text-muted-foreground bg-muted/50 px-2.5 py-1.5 rounded border border-border/40 break-words">
                  {textoIpa}
                </p>
              )}
            </div>
          ) : null;

          if (usarSpoiler) {
            return (
              <div
                key={idx}
                className="text-sm bg-muted/35 p-3 rounded-xl border border-border/60 space-y-2"
              >
                <p className="text-foreground/90 font-sans text-xs sm:text-sm">
                  {textoEs}
                </p>
                <div className="flex items-center gap-2">
                  <div
                    onClick={() => {
                      if (!revelado) toggleRevealExample(idx);
                    }}
                    className={cn(
                      "flex-1 min-w-0 text-left px-3 py-2 rounded-lg bg-muted/75 transition-colors flex items-center justify-between gap-2",
                      !revelado && "hover:bg-muted cursor-pointer",
                    )}
                  >
                    <span
                      className={cn(
                        "font-serif text-foreground italic transition-all duration-200",
                        revelado
                          ? "flashcard-example-selectable select-text"
                          : "blur-[6px] opacity-60 select-none",
                      )}
                      data-en={textoTarget}
                      data-es={textoEs}
                      dangerouslySetInnerHTML={{
                        __html: `"${resaltarPalabrasEnEjemplo(textoTarget)}"`,
                      }}
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRevealExample(idx);
                      }}
                      className={cn(
                        "shrink-0 text-[11px] text-muted-foreground inline-flex items-center gap-1 rounded transition-colors cursor-pointer",
                        revelado
                          ? "p-1 hover:text-foreground hover:bg-muted"
                          : "hover:text-foreground",
                      )}
                      title={
                        revelado
                          ? "Volver a ocultar ejemplo"
                          : "Mostrar ejemplo"
                      }
                      aria-label={
                        revelado
                          ? "Volver a ocultar ejemplo"
                          : "Mostrar ejemplo"
                      }
                    >
                      {revelado ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <>
                          <Eye className="size-3.5" />
                          <span>Ver</span>
                        </>
                      )}
                    </button>
                  </div>
                  {audioBtn}
                </div>
                {ipaBlock}
              </div>
            );
          }

          return (
            <div
              key={idx}
              className="text-sm bg-muted/35 p-3 rounded-xl border border-border/60 space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <p
                  className="flashcard-example-selectable font-serif text-foreground italic flex-1 min-w-0 select-text"
                  data-en={textoTarget}
                  data-es={textoEs}
                  dangerouslySetInnerHTML={{
                    __html: `"${resaltarPalabrasEnEjemplo(textoTarget)}"`,
                  }}
                />
                {audioBtn}
              </div>
              {textoEs && (
                <p className="text-muted-foreground font-sans text-xs sm:text-sm">
                  {textoEs}
                </p>
              )}
              {ipaBlock}
            </div>
          );
        })}
      </div>
    );
  };

  const renderImagen = () =>
    !fc.sin_imagen && fc.imagen_url ? (
      <div className="overflow-hidden rounded-xl border border-border bg-muted/20 max-h-52 flex items-center justify-center">
        <img
          src={fc.imagen_url}
          alt={fc.termino_imagen || fc.frente}
          className="w-full h-40 sm:h-48 object-cover"
        />
      </div>
    ) : null;

  return (
    <div className="flex flex-col h-full max-w-2xl w-full mx-auto">
      {/* Barra superior de sesión */}
      <div className="flex items-center justify-between gap-2 pb-3 shrink-0">
        <Button
          variant="ghost"
          size="sm"
          onClick={onSalir}
          className="gap-1.5 px-2 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          <span>Mazos</span>
        </Button>

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground truncate max-w-[140px] sm:max-w-none">
            {fc.categoria}
          </span>
          <span>•</span>
          <span className="tabular-nums">
            {completadas}/{totalSesion} ({cola.length} restantes)
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleAutoplay}
            className={cn(
              "p-1.5 rounded-lg transition-colors cursor-pointer",
              autoplay
                ? "text-primary bg-primary/10"
                : "text-muted-foreground hover:bg-muted",
            )}
            title={autoplay ? "Audio automático activado" : "Audio automático desactivado"}
          >
            {autoplay ? (
              <Volume2 className="size-4" />
            ) : (
              <VolumeX className="size-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onEditarCarta(fc)}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            title="Editar esta carta"
          >
            <Pencil className="size-4" />
          </button>
          <button
            type="button"
            onClick={async () => {
              if (!confirm(`¿Eliminar la carta "${fc.frente}"?`)) return;
              await onEliminarCarta(fc.id);
              setCola((prev) => prev.filter((it) => it.flashcard_id !== fc.id));
              setTotalSesion((t) => Math.max(0, t - 1));
            }}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
            title="Eliminar esta carta"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      </div>

      {/* Barra de progreso */}
      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden mb-4 shrink-0">
        <div
          className="h-full bg-primary transition-all duration-300 rounded-full"
          style={{ width: `${progresoPct}%` }}
        />
      </div>

      {/* Notificación flotante temporal (desaparece sola a los 2.2s) */}
      {ultimoAviso && (
        <div
          key={ultimoAviso.id}
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 pointer-events-none px-4 w-full max-w-md flex justify-center animate-in fade-in slide-in-from-bottom-2 duration-200"
        >
          <span
            className={cn(
              "text-xs font-medium px-3.5 py-1.5 rounded-full shadow-lg border backdrop-blur-md",
              ultimoAviso.tipo === "reencolada"
                ? "bg-amber-50/95 dark:bg-amber-950/90 border-amber-400/50 text-amber-800 dark:text-amber-200"
                : "bg-emerald-50/95 dark:bg-emerald-950/90 border-emerald-400/50 text-emerald-800 dark:text-emerald-200",
            )}
          >
            {ultimoAviso.texto}
          </span>
        </div>
      )}

      {/* Cuerpo de la tarjeta con scroll interno */}
      <div className="flex-1 min-h-0 overflow-y-auto pb-4">
        <div className="rounded-2xl border border-border bg-card p-5 sm:p-7 shadow-sm text-center space-y-5">
          {/* Badges superiores */}
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "text-[11px] font-semibold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1",
                esEscritura
                  ? "bg-primary/10 text-primary"
                  : itemActual.estado === "new"
                    ? "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                    : itemActual.estado === "review"
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : "bg-amber-500/10 text-amber-600 dark:text-amber-400",
              )}
            >
              {esEscritura ? (
                <>
                  <Keyboard className="size-3" />
                  Escritura
                </>
              ) : itemActual.estado === "new" ? (
                "Nueva"
              ) : itemActual.estado === "review" ? (
                "Repaso"
              ) : (
                "Aprendiendo"
              )}
            </span>

            <span
              className={cn(
                "text-[11px] font-bold px-2.5 py-0.5 rounded-full border",
                cefr.bg,
                cefr.color,
                cefr.border,
              )}
            >
              {cefr.label} • {cefr.desc}
            </span>
          </div>

          {esEscritura ? (
            /* MODO ESCRITURA */
            <div className="space-y-4">
              {renderImagen()}

              <div className="inline-flex items-center justify-center gap-2.5 max-w-full">
                <p className="font-sans text-base sm:text-lg font-semibold text-foreground whitespace-pre-wrap">
                  {fc.reverso}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    reproducirAudioFlashcard(
                      fc.audio_frente_url,
                      fc.frente,
                      langConfig.locale,
                    )
                  }
                  className="inline-flex items-center justify-center size-8 shrink-0 rounded-full bg-muted hover:bg-muted/80 text-primary transition-colors cursor-pointer"
                  title="Escuchar audio"
                >
                  <Volume2 className="size-4" />
                </button>
              </div>

              {!mostrandoRespuesta ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setMostrandoRespuesta(true);
                  }}
                  className="max-w-sm mx-auto space-y-3 pt-1"
                >
                  <Input
                    ref={inputRef}
                    value={typedAttempt}
                    onChange={(e) => setTypedAttempt(e.target.value)}
                    placeholder={`Escribe en ${langConfig.name.toLowerCase()}...`}
                    className="h-11 text-center text-base"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </form>
              ) : (
                <div className="space-y-4 pt-2 border-t border-border/70">
                  {diffEscritura && (
                    <div className="rounded-xl bg-muted/40 border border-border/60 p-3.5 font-mono text-base space-y-1.5">
                      <div className="flex flex-wrap justify-center gap-[1px]">
                        {diffEscritura.typed.length > 0 ? (
                          diffEscritura.typed.map((c, idx) => (
                            <span
                              key={idx}
                              className={cn(
                                "px-0.5 rounded-xs font-semibold",
                                c.status === "good"
                                  ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                                  : "bg-red-500/20 text-red-700 dark:text-red-300 line-through",
                              )}
                            >
                              {c.char === " " ? "\u00A0" : c.char}
                            </span>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground italic">
                            (sin respuesta escrita)
                          </span>
                        )}
                      </div>
                      {!diffEscritura.exacto && (
                        <>
                          <div className="text-xs text-muted-foreground">↓</div>
                          <div className="flex flex-wrap justify-center gap-[1px]">
                            {diffEscritura.expected.map((c, idx) => (
                              <span
                                key={idx}
                                className={cn(
                                  "px-0.5 rounded-xs font-semibold",
                                  c.status === "good"
                                    ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                                    : "bg-muted-foreground/20 text-foreground",
                                )}
                              >
                                {c.char === " " ? "\u00A0" : c.char}
                              </span>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="inline-flex items-center justify-center gap-2">
                      <h2 className="font-serif text-2xl sm:text-3xl font-bold text-foreground">
                        {fc.frente}
                      </h2>
                      <button
                        type="button"
                        onClick={() =>
                          reproducirAudioFlashcard(
                            fc.audio_frente_url,
                            fc.frente,
                            langConfig.locale,
                          )
                        }
                        className="inline-flex items-center justify-center size-8 shrink-0 rounded-full bg-muted hover:bg-muted/80 text-primary transition-colors cursor-pointer"
                      >
                        <Volume2 className="size-4" />
                      </button>
                    </div>
                    {fc.ipa && (
                      <p className="font-mono text-sm text-muted-foreground">
                        {fc.ipa}
                      </p>
                    )}
                  </div>

                  {renderEjemplos()}

                  {fc.nota_uso && (
                    <div className="text-left text-xs sm:text-sm border-l-3 border-primary/60 bg-primary/5 p-3 rounded-r-xl text-muted-foreground leading-relaxed">
                      <span className="font-semibold text-foreground">
                        💡 Nota de uso:{" "}
                      </span>
                      {fc.nota_uso}
                    </div>
                  )}

                  <FlashcardSpeakingPractice
                    flashcard={fc}
                    onBusyChange={setSpeakingOcupado}
                  />
                </div>
              )}
            </div>
          ) : (
            /* MODO RECONOCIMIENTO */
            <div className="space-y-4">
              <div className="py-4 sm:py-6 space-y-1.5">
                <div className="inline-flex items-center justify-center gap-2.5 max-w-full">
                  <h2 className="font-serif text-3xl sm:text-4xl font-bold text-foreground break-words">
                    {fc.frente}
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      reproducirAudioFlashcard(
                        fc.audio_frente_url,
                        fc.frente,
                        langConfig.locale,
                      )
                    }
                    className="inline-flex items-center justify-center size-9 shrink-0 rounded-full bg-muted hover:bg-muted/80 text-primary transition-colors cursor-pointer"
                    title="Escuchar pronunciación (R)"
                    aria-label="Escuchar pronunciación"
                  >
                    <Volume2 className="size-4" />
                  </button>
                </div>
                {fc.ipa && (
                  <p className="font-mono text-sm sm:text-base text-muted-foreground">
                    {fc.ipa}
                  </p>
                )}
              </div>

              {mostrandoRespuesta && (
                <div className="space-y-4 pt-4 border-t border-border/70 animate-in fade-in duration-150">
                  {renderImagen()}

                  <p className="font-sans text-base sm:text-lg font-semibold text-foreground leading-relaxed whitespace-pre-wrap">
                    {fc.reverso}
                  </p>

                  {renderEjemplos()}

                  {fc.nota_uso && (
                    <div className="text-left text-xs sm:text-sm border-l-3 border-primary/60 bg-primary/5 p-3 rounded-r-xl text-muted-foreground leading-relaxed">
                      <span className="font-semibold text-foreground">
                        💡 Nota de uso:{" "}
                      </span>
                      {fc.nota_uso}
                    </div>
                  )}

                  <FlashcardSpeakingPractice
                    flashcard={fc}
                    onBusyChange={setSpeakingOcupado}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Controles inferiores fijos (Mostrar respuesta o 4 botones FSRS) */}
      <div className="pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-border bg-background shrink-0">
        {!mostrandoRespuesta ? (
          <Button
            size="lg"
            className="w-full h-12 text-base font-semibold gap-2"
            onClick={() => setMostrandoRespuesta(true)}
          >
            {esEscritura ? "Comprobar respuesta" : "Mostrar respuesta"}
          </Button>
        ) : (
          <div className="space-y-1.5">
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                disabled={enviandoCalificacion}
                onClick={() => calificar(1)}
                className="flex flex-col items-center justify-center rounded-xl border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 py-2.5 px-1 transition-colors cursor-pointer disabled:opacity-50"
              >
                <span className="text-xs sm:text-sm font-bold flex items-center gap-1">
                  <RotateCcw className="size-3 hidden sm:inline" />
                  Otra vez
                </span>
                <span className="text-[11px] opacity-80">
                  {itemActual.preview_intervalos["1"] || "1 min"}
                </span>
              </button>

              <button
                type="button"
                disabled={enviandoCalificacion}
                onClick={() => calificar(2)}
                className="flex flex-col items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 py-2.5 px-1 transition-colors cursor-pointer disabled:opacity-50"
              >
                <span className="text-xs sm:text-sm font-bold">Difícil</span>
                <span className="text-[11px] opacity-80">
                  {itemActual.preview_intervalos["2"] || "6 min"}
                </span>
              </button>

              <button
                type="button"
                disabled={enviandoCalificacion}
                onClick={() => calificar(3)}
                className="flex flex-col items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 py-2.5 px-1 transition-colors cursor-pointer disabled:opacity-50"
              >
                <span className="text-xs sm:text-sm font-bold">Bien</span>
                <span className="text-[11px] opacity-80">
                  {itemActual.preview_intervalos["3"] || "10 min"}
                </span>
              </button>

              <button
                type="button"
                disabled={enviandoCalificacion}
                onClick={() => calificar(4)}
                className="flex flex-col items-center justify-center rounded-xl border border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 py-2.5 px-1 transition-colors cursor-pointer disabled:opacity-50"
              >
                <span className="text-xs sm:text-sm font-bold">Fácil</span>
                <span className="text-[11px] opacity-80">
                  {itemActual.preview_intervalos["4"] || "4 d"}
                </span>
              </button>
            </div>
            <p className="hidden md:block text-center text-[11px] text-muted-foreground">
              Atajos: <kbd className="px-1 rounded bg-muted">1</kbd>–
              <kbd className="px-1 rounded bg-muted">4</kbd> calificar ·{" "}
              <kbd className="px-1 rounded bg-muted">R</kbd> repetir audio
            </p>
          </div>
        )}
      </div>

      {/* Botón flotante + Anki al seleccionar texto dentro de los ejemplos */}
      {mostrandoRespuesta && (
        <KindleSelection
          selector=".flashcard-example-selectable"
          onRequestAnki={abrirAnkiDesdeEjemplo}
        />
      )}

      {ankiModalEjemploOpen && (
        <ModalAnki
          isOpen={ankiModalEjemploOpen}
          onClose={() => setAnkiModalEjemploOpen(false)}
          cartasIniciales={cartasEjemploPropuestas}
          chatId={0}
          origen="historia"
          onSuccess={(cartasGuardadas) => {
            const nuevas = cartasGuardadas
              .map((c) => (c.palabra_clave || c.frente || "").trim())
              .filter(Boolean);
            if (nuevas.length > 0) {
              setPalabrasAgregadasEjemplos((prev) =>
                Array.from(new Set([...prev, ...nuevas])),
              );
            }
          }}
        />
      )}
    </div>
  );
}
