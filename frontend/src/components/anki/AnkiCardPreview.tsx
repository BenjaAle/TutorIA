import { useState, useEffect } from "react";
import { ChevronLeft, ChevronRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { type CartaAnki, NIVELES_CEFR } from "./types";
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

  useEffect(() => {
    setRevealedExamples({});
    setRevealedIpas({});
  }, [currentIndex, ocultarEjemplos]);

  const toggleRevealExample = (idx: number) => {
    setRevealedExamples((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const toggleRevealIpa = (idx: number) => {
    setRevealedIpas((prev) => ({ ...prev, [idx]: !prev[idx] }));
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

  return (
    <div className="bg-muted/20 p-5 md:p-6 h-full flex flex-col justify-between overflow-y-auto relative order-1 md:order-1 border-b md:border-b-0 md:border-r border-border">
      <div className="mb-3 flex items-center justify-between shrink-0">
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

      <div className="flex flex-col rounded-xl border border-border bg-card p-4 sm:p-5 text-center shadow-sm justify-between my-auto">
        <div className="space-y-3">
          {/* Frente */}
          <div className="py-1.5 border-b border-border/60">
            <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground block mb-0.5">
              Frente
            </span>
            <p className="font-serif text-xl sm:text-2xl font-bold text-foreground">
              {card?.frente || "Concepto"}
            </p>
          </div>

          {/* Reverso */}
          <div className="py-1.5">
            <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground block mb-1.5">
              Reverso
            </span>

            {/* Previsualización de Imagen Pexels */}
            {!card?.sin_imagen &&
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
              ) : null)}

            <p className="font-sans text-sm font-semibold text-foreground/90 leading-relaxed whitespace-pre-wrap">
              {card?.reverso?.replace(/<br\s*\/?>/gi, "\n") || "Definición"}
            </p>
          </div>

          {/* Ejemplos si existen */}
          {ejemplos && ejemplos.length > 0 && (
            <div className="space-y-1.5 text-left max-h-48 overflow-y-auto pr-1">
              {ejemplos.map((ex, idx) => {
                const textoTarget = ex.en.replace(/\[|\]/g, "").trim();
                const textoEs = (ex.es || "").replace(/\[|\]/g, "").trim();
                const textoIpa = (ex.ipa || "").trim();
                const usarSpoiler = ocultarEjemplos && Boolean(textoEs);
                const revelado = Boolean(revealedExamples[idx]);
                const ipaAbierto = Boolean(revealedIpas[idx]);

                const ipaSection = textoIpa ? (
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => toggleRevealIpa(idx)}
                      className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                      aria-expanded={ipaAbierto}
                    >
                      <span>🗣️ IPA</span>
                    </button>
                    {ipaAbierto && (
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground bg-muted/50 px-2 py-1 rounded border border-border/40 break-words">
                        {textoIpa}
                      </p>
                    )}
                  </div>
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
                      <button
                        type="button"
                        onClick={() => toggleRevealExample(idx)}
                        className="w-full text-left px-2 py-1.5 rounded bg-muted/70 hover:bg-muted transition-colors flex items-center justify-between gap-2 cursor-pointer"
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
                      {ipaSection}
                    </div>
                  );
                }

                return (
                  <div
                    key={idx}
                    className="text-xs bg-muted/30 p-2 rounded-md border border-border/50 space-y-0.5"
                  >
                    <p className="font-serif text-foreground italic">
                      "{textoTarget}"
                    </p>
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
              <span className="font-semibold text-foreground">💡 Nota de uso: </span>
              {card.observacion}
            </div>
          )}
        </div>

        <div className="pt-2.5 mt-3 border-t border-border/40 text-[10px] text-muted-foreground flex justify-between items-center shrink-0">
          <span>
            Categoría: {card?.categoria || (origen === "speaking" ? "Speaking" : "Vocabulario")}
          </span>
          <span>
            Mazo: {langConfig.deckName}::{card?.categoria || (origen === "speaking" ? "Speaking" : "Vocabulario")}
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
