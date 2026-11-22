import React from "react";
import { Eye, MousePointerClick, Puzzle, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ClozeWordSelectorProps {
  sentence: string;
  palabraOculta: string;
  onChange: (newPalabraOculta: string) => void;
  translation?: string;
}

export default function ClozeWordSelector({
  sentence,
  palabraOculta,
  onChange,
  translation: _translation,
}: ClozeWordSelectorProps) {
  // Tokenizar la oración preservando signos de puntuación y palabras limpias
  const rawWords = (sentence || "").trim().split(/\s+/).filter(Boolean);

  const tokens = rawWords.map((raw, idx) => {
    const clean = raw.replace(/^[^\w']+|[^\w']+$/g, "").trim();
    let leading = "";
    let trailing = "";
    if (clean) {
      const startIdx = raw.indexOf(clean);
      leading = raw.slice(0, startIdx);
      trailing = raw.slice(startIdx + clean.length);
    } else {
      leading = raw;
    }
    return { id: idx, raw, clean, leading, trailing };
  });

  // Determinar qué índices de tokens están seleccionados actualmente
  const targetWords = (palabraOculta || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  let selectedIndices: number[] = [];
  if (targetWords.length > 0 && tokens.length > 0) {
    // Buscar coincidencia consecutiva exacta
    for (let start = 0; start <= tokens.length - targetWords.length; start++) {
      let matches = true;
      for (let offset = 0; offset < targetWords.length; offset++) {
        if (tokens[start + offset].clean.toLowerCase() !== targetWords[offset]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        selectedIndices = Array.from(
          { length: targetWords.length },
          (_, o) => start + o,
        );
        break;
      }
    }

    // Fallback: si no coincide consecutivamente, marcar los tokens individuales coincidentes
    if (selectedIndices.length === 0) {
      tokens.forEach((tok, idx) => {
        if (tok.clean && targetWords.includes(tok.clean.toLowerCase())) {
          selectedIndices.push(idx);
        }
      });
    }
  }

  // Manejador al hacer clic en una palabra
  const handleTokenClick = (idx: number, e: React.MouseEvent) => {
    e.preventDefault();
    if (!tokens[idx]?.clean) return;

    if (selectedIndices.length === 0) {
      onChange(tokens[idx].clean);
      return;
    }

    const min = Math.min(...selectedIndices);
    const max = Math.max(...selectedIndices);

    // Si mantiene presionada la tecla Shift: seleccionar rango
    if (e.shiftKey) {
      const rangeStart = Math.min(min, idx);
      const rangeEnd = Math.max(max, idx);
      const phrase = tokens
        .slice(rangeStart, rangeEnd + 1)
        .map((t) => t.clean)
        .filter(Boolean)
        .join(" ");
      onChange(phrase);
      return;
    }

    // Si hace clic en un token ya seleccionado
    if (selectedIndices.includes(idx)) {
      if (selectedIndices.length === 1) {
        // Deseleccionar único token
        onChange("");
      } else if (idx === min) {
        // Deseleccionar el borde izquierdo
        const phrase = tokens
          .slice(min + 1, max + 1)
          .map((t) => t.clean)
          .filter(Boolean)
          .join(" ");
        onChange(phrase);
      } else if (idx === max) {
        // Deseleccionar el borde derecho
        const phrase = tokens
          .slice(min, max)
          .map((t) => t.clean)
          .filter(Boolean)
          .join(" ");
        onChange(phrase);
      } else {
        // Clic en una palabra intermedia: aislar solo esta palabra
        onChange(tokens[idx].clean);
      }
      return;
    }

    // Si hace clic en un token adyacente a la selección actual (expandir frase/colocación)
    if (idx === max + 1) {
      const phrase = tokens
        .slice(min, max + 2)
        .map((t) => t.clean)
        .filter(Boolean)
        .join(" ");
      onChange(phrase);
      return;
    }
    if (idx === min - 1) {
      const phrase = tokens
        .slice(min - 1, max + 1)
        .map((t) => t.clean)
        .filter(Boolean)
        .join(" ");
      onChange(phrase);
      return;
    }

    // Si hace clic en una palabra no adyacente: cambiar la selección a esta nueva palabra
    onChange(tokens[idx].clean);
  };

  // Soporte para selección directa con el mouse arrastrando sobre la oración
  const handleMouseUp = () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const text = selection.toString().trim();
    if (!text) return;
    const cleanText = text.replace(/^[^\w']+|[^\w']+$/g, "").trim();
    if (
      cleanText &&
      sentence.toLowerCase().includes(cleanText.toLowerCase())
    ) {
      const escaped = cleanText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = sentence.match(new RegExp(escaped, "i"));
      if (match) {
        onChange(match[0]);
      }
    }
  };

  // Renderizar la vista previa del Cloze
  const renderClozePreview = () => {
    if (!sentence) return null;
    if (!palabraOculta || selectedIndices.length === 0) {
      return (
        <span className="italic text-muted-foreground/80">
          "{sentence}"{" "}
          <span className="text-[11px] font-normal not-italic text-amber-600 dark:text-amber-400 ml-1">
            (sin palabra oculta seleccionada)
          </span>
        </span>
      );
    }

    const min = Math.min(...selectedIndices);
    const max = Math.max(...selectedIndices);

    const before = tokens.slice(0, min).map((t) => t.raw).join(" ");
    const after = tokens.slice(max + 1).map((t) => t.raw).join(" ");

    return (
      <span className="leading-relaxed">
        {before ? `${before} ` : ""}
        <span className="inline-flex items-center px-2 py-0.5 rounded border border-primary/40 bg-primary/10 text-primary font-mono font-bold text-xs shadow-2xs">
          [ {palabraOculta} ]
        </span>
        {after ? ` ${after}` : ""}
      </span>
    );
  };

  return (
    <div className="p-3 rounded-xl bg-card border border-border/80 space-y-3 animate-in fade-in duration-150 shadow-2xs">
      {/* Barra superior de estado */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Puzzle className="size-3.5 text-primary" />
          <span className="text-xs font-semibold text-foreground">
            Palabra o frase a ocultar:
          </span>
        </div>

        <div className="flex items-center gap-2">
          {palabraOculta ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-primary bg-primary/10 border border-primary/30 px-2.5 py-0.5 rounded-full shadow-2xs">
                "{palabraOculta}"
              </span>
              <button
                type="button"
                onClick={() => onChange("")}
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
                title="Quitar palabra oculta"
              >
                <X className="size-3" /> Limpiar
              </button>
            </div>
          ) : (
            <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium italic flex items-center gap-1">
              <MousePointerClick className="size-3" /> Toca una o más palabras abajo
            </span>
          )}
        </div>
      </div>

      {/* Oración interactiva con palabras clickeables */}
      <div
        onMouseUp={handleMouseUp}
        className="p-2.5 rounded-lg bg-muted/30 border border-border/50 text-sm leading-relaxed"
      >
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium mb-1.5 select-none flex items-center justify-between">
          <span>Haz clic en las palabras que deseas ocultar:</span>
          {tokens.length > 1 && (
            <span className="text-[9px] text-muted-foreground/75 normal-case">
              (Toca palabras adyacentes para armar frases o expresiones)
            </span>
          )}
        </p>
        <div className="flex flex-wrap items-baseline gap-x-1 gap-y-1.5 pt-0.5">
          {tokens.map((tok) => {
            const isSelected = selectedIndices.includes(tok.id);

            return (
              <span key={tok.id} className="inline-flex items-baseline">
                {tok.leading && (
                  <span className="text-muted-foreground/70 select-none">
                    {tok.leading}
                  </span>
                )}
                {tok.clean ? (
                  <button
                    type="button"
                    onClick={(e) => handleTokenClick(tok.id, e)}
                    className={cn(
                      "text-xs px-2 py-0.5 rounded-md transition-all cursor-pointer select-none font-medium",
                      isSelected
                        ? "bg-primary text-primary-foreground font-bold shadow-xs ring-2 ring-primary/30"
                        : "bg-background text-foreground/85 hover:bg-primary/10 hover:text-primary border border-border/70 hover:border-primary/40",
                    )}
                    title={
                      isSelected
                        ? "Clic para deseleccionar"
                        : "Clic para ocultar en Cloze"
                    }
                  >
                    {tok.clean}
                  </button>
                ) : (
                  <span className="text-muted-foreground">{tok.raw}</span>
                )}
                {tok.trailing && (
                  <span className="text-muted-foreground/70 select-none">
                    {tok.trailing}
                  </span>
                )}
              </span>
            );
          })}
        </div>
      </div>

      {/* Vista previa en vivo del Cloze */}
      <div className="pt-2 border-t border-border/40 space-y-1">
        <div className="flex items-center justify-between text-[10px] font-medium text-muted-foreground uppercase tracking-wider select-none">
          <span className="flex items-center gap-1">
            <Eye className="size-3 text-primary" /> Vista previa en el juego Cloze:
          </span>
          {palabraOculta && (
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold lowercase">
              ✓ 1 hueco listo
            </span>
          )}
        </div>
        <div className="font-serif text-xs md:text-sm leading-relaxed text-foreground bg-muted/20 rounded-md p-2 border border-border/40">
          {renderClozePreview()}
        </div>
      </div>
    </div>
  );
}
