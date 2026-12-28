import { useState, useEffect } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Keyboard,
  Loader2,
  RotateCcw,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/field";
import { cn } from "@/lib/utils";
import {
  type CartaAnki,
  NIVELES_CEFR,
  extraerPalabraEscritura,
  separarPalabraEIpa,
} from "./types";
import { useLanguage } from "../../context/LanguageContext";

export interface AnkiCardPreviewProps {
  card?: CartaAnki;
  origen?: "chat" | "historia" | "cloze" | "speaking";
  buscandoFotos?: boolean;
  ocultarEjemplos?: boolean;
  currentIndex: number;
  totalCartas: number;
  onPrev: () => void;
  onNext: () => void;
}

type DiffChar = {
  char: string;
  status: "good" | "bad" | "missed";
};

function simularCorreccionAnki(
  intento: string,
  objetivo: string,
): { typed: DiffChar[]; expected: DiffChar[]; exacto: boolean } {
  const a = intento.trim();
  const b = objetivo.trim();
  const maxLen = Math.max(a.length, b.length);
  const typed: DiffChar[] = [];
  const expected: DiffChar[] = [];

  for (let i = 0; i < maxLen; i++) {
    const ca = a[i];
    const cb = b[i];
    if (ca !== undefined && cb !== undefined) {
      if (ca === cb) {
        typed.push({ char: ca, status: "good" });
        expected.push({ char: cb, status: "good" });
      } else {
        typed.push({ char: ca, status: "bad" });
        expected.push({ char: cb, status: "missed" });
      }
    } else if (ca !== undefined) {
      typed.push({ char: ca, status: "bad" });
    } else if (cb !== undefined) {
      expected.push({ char: cb, status: "missed" });
    }
  }

  return { typed, expected, exacto: a === b && b.length > 0 };
}

export default function AnkiCardPreview({
  card,
  origen,
  buscandoFotos,
  ocultarEjemplos = true,
  currentIndex,
  totalCartas,
  onPrev,
  onNext,
}: AnkiCardPreviewProps) {
  const { langConfig } = useLanguage();
  const [revealedExamples, setRevealedExamples] = useState<
    Record<number, boolean>
  >({});
  const [revealedIpas, setRevealedIpas] = useState<Record<number, boolean>>({});
  const [previewMode, setPreviewMode] = useState<
    "reconocimiento" | "escritura"
  >("reconocimiento");
  const [typedAttempt, setTypedAttempt] = useState("");
  const [checkedWriting, setCheckedWriting] = useState(false);

  const tieneEscritura = Boolean(card?.incluir_escritura);
  const { palabra: palabraVisible, ipa: ipaLegacy } = separarPalabraEIpa(
    card?.frente,
  );
  const ipaFrente = (card?.ipa || "").trim() || ipaLegacy;
  const objetivoEscritura =
    (card?.palabra_escritura || "").trim() ||
    extraerPalabraEscritura(card?.frente);
  const textoAudioFrente = extraerPalabraEscritura(card?.frente);
  const mostrarAudioFrente =
    Boolean(textoAudioFrente) && !textoAudioFrente.includes("____");

  useEffect(() => {
    setRevealedExamples({});
    setRevealedIpas({});
    setTypedAttempt("");
    setCheckedWriting(false);
  }, [currentIndex, ocultarEjemplos]);

  // Al activar/desactivar escritura en la carta actual, cambiar la vista automáticamente para previsualizarla
  useEffect(() => {
    if (tieneEscritura) {
      setPreviewMode("escritura");
    } else {
      setPreviewMode("reconocimiento");
    }
    setTypedAttempt("");
    setCheckedWriting(false);
  }, [tieneEscritura, currentIndex]);

  const toggleRevealExample = (idx: number) => {
    setRevealedExamples((prev) => {
      const nextVal = !prev[idx];
      if (!nextVal) {
        setRevealedIpas((prevIpa) => ({ ...prevIpa, [idx]: false }));
      }
      return { ...prev, [idx]: nextVal };
    });
  };

  const toggleRevealIpa = (idx: number) => {
    setRevealedIpas((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const reproducirAudioPreview = (texto?: string) => {
    const limpio = (texto ?? objetivoEscritura)
      .replace(/\*+/g, "")
      .replace(/\[|\]/g, "")
      .trim();
    if (!window.speechSynthesis || !limpio) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(limpio);
    utterance.lang = langConfig.locale;
    utterance.rate = 0.92;
    window.speechSynthesis.speak(utterance);
  };

  const cefr =
    NIVELES_CEFR.find((n) => n.id === (card?.nivel_cefr || "B1")) ||
    NIVELES_CEFR[2];

  const ejemplos =
    card?.ejemplos && card.ejemplos.length > 0
      ? card.ejemplos
      : (card?.ejemplo_ingles || "")
          .split("|")
          .map((s, idx) => ({
            en: s.trim(),
            es: (card?.ejemplo_espanol || "").split("|")[idx]?.trim() || "",
            ipa: "",
          }))
          .filter((e) => e.en);

  const diff = checkedWriting
    ? simularCorreccionAnki(typedAttempt, objetivoEscritura)
    : null;

  const renderImagen = () =>
    !card?.sin_imagen &&
    (card?.url_imagen ? (
      <div className="mb-2.5 overflow-hidden rounded-lg border border-border shadow-2xs max-h-36 bg-muted/20 flex items-center justify-center">
        <img
          src={card.url_imagen}
          alt={card.termino_imagen || "Imagen Pexels"}
          className="w-full h-28 sm:h-32 object-cover"
          loading="lazy"
        />
      </div>
    ) : buscandoFotos ? (
      <div className="mb-2.5 h-28 rounded-lg border border-dashed border-border/80 flex flex-col items-center justify-center text-xs text-muted-foreground gap-1.5 bg-muted/20 animate-pulse">
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
        <span>Buscando imagen en Pexels...</span>
      </div>
    ) : null);

  return (
    <div className="bg-muted/45 dark:bg-muted/25 p-4 pb-5 md:p-6 md:h-full flex flex-col justify-between md:overflow-y-auto relative order-1 md:order-1 md:border-r-2 border-border shrink-0">
      <div className="mb-3 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Vista previa de la carta
          </span>
          <span
            className={cn(
              "text-[11px] font-bold px-2.5 py-0.5 rounded-full border flex items-center gap-1 shadow-2xs",
              cefr.bg,
              cefr.color,
              cefr.border,
            )}
          >
            Nivel {cefr.label} • {cefr.desc}
          </span>
        </div>

        {/* Selector de Tarjeta 1 / Tarjeta 2 cuando el modo escritura está activo */}
        {tieneEscritura && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-muted/70 border border-border/60">
            <button
              type="button"
              onClick={() => setPreviewMode("reconocimiento")}
              className={cn(
                "text-[11px] font-medium py-1 px-2 rounded-md transition-all cursor-pointer",
                previewMode === "reconocimiento"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Tarjeta 1: Normal
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode("escritura")}
              className={cn(
                "text-[11px] font-medium py-1 px-2 rounded-md transition-all inline-flex items-center justify-center gap-1 cursor-pointer",
                previewMode === "escritura"
                  ? "bg-background text-primary shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Keyboard className="size-3" aria-hidden="true" />
              Tarjeta 2: Escritura
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col rounded-xl border border-border bg-card p-4 sm:p-5 text-center shadow-sm justify-between my-auto">
        {previewMode === "escritura" && tieneEscritura ? (
          <div className="space-y-3">
            {/* Tarjeta 2: Frente (Significado + Imagen + Audio + Caja {{type}}) */}
            <div className="py-1.5 border-b border-border/60 space-y-2">
              <span className="inline-flex items-center gap-1 text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-primary/10 text-primary">
                ✍️ Tarjeta 2 · Frente (Escritura)
              </span>

              {renderImagen()}

              <div className="inline-flex items-center justify-center gap-2 max-w-full">
                <p className="font-sans text-sm font-semibold text-foreground/95 leading-relaxed whitespace-pre-wrap">
                  {card?.reverso?.replace(/<br\s*\/?>/gi, "\n") || "Definición"}
                </p>
                {mostrarAudioFrente && (
                  <button
                    type="button"
                    onClick={() => reproducirAudioPreview()}
                    className="inline-flex items-center justify-center size-7 shrink-0 rounded-full bg-muted hover:bg-muted/80 text-primary transition-colors cursor-pointer"
                    title="Escuchar audio"
                    aria-label="Escuchar audio"
                  >
                    <Volume2 className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="pt-1 max-w-xs mx-auto space-y-2">
                <div className="flex gap-1.5">
                  <Input
                    value={typedAttempt}
                    onChange={(e) => {
                      setTypedAttempt(e.target.value);
                      if (checkedWriting) setCheckedWriting(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setCheckedWriting(true);
                      }
                    }}
                    placeholder={`Escribe en ${langConfig.name.toLowerCase()}...`}
                    className="h-8 text-xs text-center"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-8 px-2.5 text-xs shrink-0"
                    onClick={() => setCheckedWriting(true)}
                  >
                    Probar
                  </Button>
                </div>
              </div>
            </div>

            {/* Simulación del Reverso (Corrección letra por letra de Anki) */}
            <div className="py-1.5 space-y-2">
              <div className="flex items-center justify-center gap-2">
                <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                  Reverso · Corrección letra por letra
                </span>
                {checkedWriting && (
                  <button
                    type="button"
                    onClick={() => {
                      setTypedAttempt("");
                      setCheckedWriting(false);
                    }}
                    className="text-[10px] text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <RotateCcw className="size-2.5" aria-hidden="true" />
                    Limpiar
                  </button>
                )}
              </div>

              {diff ? (
                <div className="rounded-lg bg-muted/40 border border-border/60 p-2.5 font-mono text-sm space-y-1">
                  <div className="flex flex-wrap justify-center gap-[1px]">
                    {diff.typed.length > 0 ? (
                      diff.typed.map((c, idx) => (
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
                        (sin texto)
                      </span>
                    )}
                  </div>
                  {!diff.exacto && (
                    <>
                      <div className="text-[10px] text-muted-foreground">↓</div>
                      <div className="flex flex-wrap justify-center gap-[1px]">
                        {diff.expected.map((c, idx) => (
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
              ) : (
                <div className="rounded-lg bg-muted/30 border border-dashed border-border/70 p-2.5 text-xs text-muted-foreground">
                  Escribe arriba y pulsa <b>Probar</b> para simular cómo Anki
                  corrige{" "}
                  <span className="font-mono font-semibold text-foreground">
                    {objetivoEscritura || "la palabra"}
                  </span>{" "}
                  letra por letra.
                </div>
              )}

              <div className="pt-1 space-y-0.5">
                <div className="inline-flex items-center justify-center gap-2 max-w-full">
                  <p className="font-serif text-lg font-bold text-foreground">
                    {palabraVisible || "Concepto"}
                  </p>
                  {mostrarAudioFrente && (
                    <button
                      type="button"
                      onClick={() => reproducirAudioPreview(textoAudioFrente)}
                      className="inline-flex items-center justify-center size-7 shrink-0 rounded-full bg-muted hover:bg-muted/80 text-primary transition-colors cursor-pointer"
                      title="Escuchar pronunciación"
                      aria-label="Escuchar pronunciación"
                    >
                      <Volume2 className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                {ipaFrente && (
                  <p className="font-mono text-xs text-muted-foreground">
                    {ipaFrente}
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Tarjeta 1: Frente */}
            <div className="py-1.5 border-b border-border/60 space-y-0.5">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground block">
                Frente
              </span>
              <div className="inline-flex items-center justify-center gap-2 max-w-full">
                <p className="font-serif text-xl sm:text-2xl font-bold text-foreground">
                  {palabraVisible || "Concepto"}
                </p>
                {mostrarAudioFrente && (
                  <button
                    type="button"
                    onClick={() => reproducirAudioPreview(textoAudioFrente)}
                    className="inline-flex items-center justify-center size-7 shrink-0 rounded-full bg-muted hover:bg-muted/80 text-primary transition-colors cursor-pointer"
                    title="Escuchar pronunciación"
                    aria-label="Escuchar pronunciación"
                  >
                    <Volume2 className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              {ipaFrente && (
                <p className="font-mono text-xs sm:text-sm text-muted-foreground">
                  {ipaFrente}
                </p>
              )}
            </div>

            {/* Tarjeta 1: Reverso */}
            <div className="py-1.5">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground block mb-1.5">
                Reverso
              </span>

              {renderImagen()}

              <p className="font-sans text-sm font-semibold text-foreground/90 leading-relaxed whitespace-pre-wrap">
                {card?.reverso?.replace(/<br\s*\/?>/gi, "\n") || "Definición"}
              </p>
            </div>

            {/* Ejemplos si existen */}
            {ejemplos && ejemplos.length > 0 && (
              <div className="space-y-1.5 text-left">
                {ejemplos.map((ex, idx) => {
                  const textoTarget = ex.en.replace(/\[|\]/g, "").trim();
                  const textoEs = (ex.es || "").replace(/\[|\]/g, "").trim();
                  const textoIpa = (ex.ipa || "").trim();
                  const usarSpoiler = ocultarEjemplos && Boolean(textoEs);
                  const revelado = Boolean(revealedExamples[idx]);
                  const ipaAbierto = Boolean(revealedIpas[idx]);

                  const mostrarBotonIpa = Boolean(textoIpa) && (!usarSpoiler || revelado);

                  const ipaSection = mostrarBotonIpa ? (
                    <div className="pt-0.5 space-y-1">
                      <button
                        type="button"
                        onClick={() => toggleRevealIpa(idx)}
                        className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                        aria-expanded={ipaAbierto}
                      >
                        <span>🗣️ IPA</span>
                      </button>
                      {ipaAbierto && (
                        <p className="font-mono text-[11px] text-muted-foreground bg-muted/50 px-2 py-1 rounded border border-border/40 break-words">
                          {textoIpa}
                        </p>
                      )}
                    </div>
                  ) : null;

                  const audioBtnEjemplo = textoTarget ? (
                    <button
                      type="button"
                      onClick={() => reproducirAudioPreview(textoTarget)}
                      className="inline-flex items-center justify-center size-7 shrink-0 rounded-full bg-muted hover:bg-muted/80 text-primary transition-colors cursor-pointer"
                      title="Escuchar ejemplo"
                      aria-label="Escuchar ejemplo"
                    >
                      <Volume2 className="size-3.5" aria-hidden="true" />
                    </button>
                  ) : null;

                  if (usarSpoiler) {
                    return (
                      <div
                        key={idx}
                        className="text-xs bg-muted/30 p-2 rounded-md border border-border/50 space-y-1.5"
                      >
                        <p className="text-foreground/90 font-sans text-[11px]">
                          {textoEs}
                        </p>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleRevealExample(idx)}
                            className="flex-1 min-w-0 text-left px-2 py-1.5 rounded bg-muted/70 hover:bg-muted transition-colors flex items-center justify-between gap-2 cursor-pointer"
                            title={
                              revelado
                                ? "Clic para volver a ocultar"
                                : "Clic para revelar ejemplo"
                            }
                          >
                            <span
                              className={cn(
                                "font-serif text-foreground italic transition-all duration-200",
                                !revelado && "blur-[5px] opacity-60 select-none",
                              )}
                            >
                              "{textoTarget}"
                            </span>
                            <span className="shrink-0 text-[10px] text-muted-foreground inline-flex items-center gap-1">
                              {revelado ? (
                                <EyeOff className="size-3" aria-hidden="true" />
                              ) : (
                                <>
                                  <Eye className="size-3" aria-hidden="true" />
                                  <span>Ver</span>
                                </>
                              )}
                            </span>
                          </button>
                          {audioBtnEjemplo}
                        </div>
                        {ipaSection}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={idx}
                      className="text-xs bg-muted/30 p-2 rounded-md border border-border/50 space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-serif text-foreground italic flex-1 min-w-0">
                          "{textoTarget}"
                        </p>
                        {audioBtnEjemplo}
                      </div>
                      {textoEs && (
                        <p className="text-muted-foreground font-sans text-[11px]">
                          {textoEs}
                        </p>
                      )}
                      {ipaSection}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Nota de uso si existe */}
            {card?.observacion && (
              <div className="text-left text-[11px] border-l-2 border-primary/50 bg-primary/5 p-2 rounded-r text-muted-foreground">
                <span className="font-semibold text-foreground">
                  💡 Nota de uso:{" "}
                </span>
                {card.observacion}
              </div>
            )}
          </div>
        )}

        <div className="pt-2.5 mt-3 border-t border-border/40 text-[10px] text-muted-foreground flex justify-between items-center shrink-0">
          <span>
            Categoría:{" "}
            {card?.categoria ||
              (origen === "speaking" ? "Speaking" : "Vocabulario")}
          </span>
          <span>
            Mazo: {langConfig.deckName}::
            {card?.categoria ||
              (origen === "speaking" ? "Speaking" : "Vocabulario")}
          </span>
        </div>
      </div>

      {/* Navigador de Cartas */}
      {totalCartas > 1 && (
        <div className="mt-3 flex items-center justify-between px-2 shrink-0">
          <Button
            variant="outline"
            size="icon-sm"
            disabled={currentIndex === 0}
            onClick={onPrev}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div className="text-sm font-medium">
            Carta {currentIndex + 1} de {totalCartas}
          </div>
          <Button
            variant="outline"
            size="icon-sm"
            disabled={currentIndex === totalCartas - 1}
            onClick={onNext}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
