import React, { useRef } from "react";
import { Eye, MousePointerClick, Puzzle, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ClozeWordSelectorProps {
  sentence: string;
  palabraOculta: string;
  onChange: (newPalabraOculta: string) => void;
  translation?: string;
}

interface WordToken {
  id: number;
  raw: string;
  clean: string;
  leading: string;
  trailing: string;
}

const EDGE_PUNCT_REGEX = /^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu;

function cleanWord(text: string): string {
  return text.replace(EDGE_PUNCT_REGEX, "").trim();
}

function serializeSelectedIndices(
  indices: number[],
  tokens: WordToken[],
): string {
  const uniqueSorted = Array.from(new Set(indices))
    .filter((i) => i >= 0 && i < tokens.length && Boolean(tokens[i]?.clean))
    .sort((a, b) => a - b);

  if (uniqueSorted.length === 0) return "";

  const groups: string[] = [];
  let currentGroup: string[] = [tokens[uniqueSorted[0]].clean];

  for (let i = 1; i < uniqueSorted.length; i++) {
    if (uniqueSorted[i] === uniqueSorted[i - 1] + 1) {
      currentGroup.push(tokens[uniqueSorted[i]].clean);
    } else {
      groups.push(currentGroup.join(" "));
      currentGroup = [tokens[uniqueSorted[i]].clean];
    }
  }
  groups.push(currentGroup.join(" "));

  return groups.join(", ");
}

export default function ClozeWordSelector({
  sentence,
  palabraOculta,
  onChange,
  translation: _translation,
}: ClozeWordSelectorProps) {
  const lastClickedIdxRef = useRef<number | null>(null);

  // Tokenizar la oración preservando signos de puntuación y caracteres Unicode (inglés y portugués)
  const rawWords = (sentence || "").trim().split(/\s+/).filter(Boolean);

  const tokens: WordToken[] = rawWords.map((raw, idx) => {
    const clean = cleanWord(raw);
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

  // Determinar qué índices de tokens están seleccionados actualmente (soporta múltiples grupos separados por comas)
  const rawGroups = (palabraOculta || "")
    .split(",")
    .map((g) => g.trim())
    .filter(Boolean);

  const selectedSet = new Set<number>();

  if (rawGroups.length > 0 && tokens.length > 0) {
    for (const group of rawGroups) {
      const targetWords = group
        .split(/\s+/)
        .map((w) => cleanWord(w).toLowerCase())
        .filter(Boolean);

      if (targetWords.length === 0) continue;

      let matched = false;
      // 1. Buscar coincidencia consecutiva no usada
      for (let start = 0; start <= tokens.length - targetWords.length; start++) {
        let allMatch = true;
        for (let offset = 0; offset < targetWords.length; offset++) {
          const idx = start + offset;
          if (
            selectedSet.has(idx) ||
            tokens[idx].clean.toLowerCase() !== targetWords[offset]
          ) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          for (let offset = 0; offset < targetWords.length; offset++) {
            selectedSet.add(start + offset);
          }
          matched = true;
          break;
        }
      }

      // 2. Fallback: si el grupo no coincide consecutivamente, marcar palabras individuales libres
      if (!matched) {
        for (const tw of targetWords) {
          const found = tokens.find(
            (tok) => !selectedSet.has(tok.id) && tok.clean.toLowerCase() === tw,
          );
          if (found) {
            selectedSet.add(found.id);
          }
        }
      }
    }
  }

  const selectedIndices = Array.from(selectedSet).sort((a, b) => a - b);

  // Manejador al hacer clic en cualquier palabra: selección libre e independiente (toggle)
  const handleTokenClick = (idx: number, e: React.MouseEvent) => {
    e.preventDefault();
    if (!tokens[idx]?.clean) return;

    const nextSet = new Set<number>(selectedIndices);

    // Shift + clic: seleccionar todo el rango entre el último clic y esta palabra (sumando a lo ya seleccionado)
    if (e.shiftKey && lastClickedIdxRef.current !== null) {
      const rangeStart = Math.min(lastClickedIdxRef.current, idx);
      const rangeEnd = Math.max(lastClickedIdxRef.current, idx);
      for (let i = rangeStart; i <= rangeEnd; i++) {
        if (tokens[i]?.clean) nextSet.add(i);
      }
      lastClickedIdxRef.current = idx;
      onChange(serializeSelectedIndices(Array.from(nextSet), tokens));
      return;
    }

    // Clic normal: alternar (seleccionar o deseleccionar) esta palabra libremente sin afectar las demás
    if (nextSet.has(idx)) {
      nextSet.delete(idx);
    } else {
      nextSet.add(idx);
    }

    lastClickedIdxRef.current = idx;
    onChange(serializeSelectedIndices(Array.from(nextSet), tokens));
  };

  // Soporte para seleccionar varias palabras arrastrando el mouse y añadirlas a la selección actual
  const handleMouseUp = () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const text = selection.toString().trim();
    if (!text) return;

    const draggedWords = text
      .split(/\s+/)
      .map((w) => cleanWord(w).toLowerCase())
      .filter(Boolean);
    if (draggedWords.length === 0) return;

    for (let start = 0; start <= tokens.length - draggedWords.length; start++) {
      let matches = true;
      for (let offset = 0; offset < draggedWords.length; offset++) {
        if (tokens[start + offset].clean.toLowerCase() !== draggedWords[offset]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        const nextSet = new Set<number>(selectedIndices);
        for (let offset = 0; offset < draggedWords.length; offset++) {
          nextSet.add(start + offset);
        }
        onChange(serializeSelectedIndices(Array.from(nextSet), tokens));
        selection.removeAllRanges();
        break;
      }
    }
  };

  // Contar huecos reales (cada palabra seleccionada genera una casilla en ClozePage)
  const hiddenCount = selectedIndices.length;

  // Renderizar la vista previa del Cloze soportando múltiples palabras/frases no consecutivas
  const renderClozePreview = () => {
    if (!sentence) return null;
    if (selectedIndices.length === 0) {
      return (
        <span className="italic text-muted-foreground/80">
          "{sentence}"{" "}
          <span className="text-[11px] font-normal not-italic text-amber-600 dark:text-amber-400 ml-1">
            (sin palabras ocultas seleccionadas)
          </span>
        </span>
      );
    }

    const parts: React.ReactNode[] = [];
    let i = 0;

    while (i < tokens.length) {
      if (selectedSet.has(i)) {
        const groupTokens: WordToken[] = [];
        while (i < tokens.length && selectedSet.has(i)) {
          groupTokens.push(tokens[i]);
          i++;
        }
        const first = groupTokens[0];
        const last = groupTokens[groupTokens.length - 1];
        const phraseText = groupTokens.map((t) => t.clean).join(" ");

        parts.push(
          <span key={`sel-${first.id}`} className="inline">
            {first.leading}
            <span className="inline-flex items-center px-2 py-0.5 rounded border border-primary/40 bg-primary/10 text-primary font-mono font-bold text-xs shadow-2xs">
              [ {phraseText} ]
            </span>
            {last.trailing}
            {i < tokens.length ? " " : ""}
          </span>,
        );
      } else {
        const plainTokens: WordToken[] = [];
        while (i < tokens.length && !selectedSet.has(i)) {
          plainTokens.push(tokens[i]);
          i++;
        }
        parts.push(
          <span key={`txt-${plainTokens[0].id}`}>
            {plainTokens.map((t) => t.raw).join(" ")}
            {i < tokens.length ? " " : ""}
          </span>,
        );
      }
    }

    return <span className="leading-relaxed">{parts}</span>;
  };

  return (
    <div className="p-3 rounded-xl bg-card border border-border/80 space-y-3 animate-in fade-in duration-150 shadow-2xs">
      {/* Barra superior de estado */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Puzzle className="size-3.5 text-primary" />
          <span className="text-xs font-semibold text-foreground">
            Palabras a ocultar:
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {rawGroups.length > 0 ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              {rawGroups.map((g, idx) => (
                <span
                  key={`${g}-${idx}`}
                  className="inline-flex items-center gap-1 font-mono text-xs font-bold text-primary bg-primary/10 border border-primary/30 px-2 py-0.5 rounded-full shadow-2xs"
                >
                  "{g}"
                </span>
              ))}
              <button
                type="button"
                onClick={() => {
                  lastClickedIdxRef.current = null;
                  onChange("");
                }}
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-destructive transition-colors cursor-pointer ml-1"
                title="Quitar todas las palabras ocultas"
              >
                <X className="size-3" /> Limpiar
              </button>
            </div>
          ) : (
            <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium italic flex items-center gap-1">
              <MousePointerClick className="size-3" /> Toca las palabras que quieras ocultar
            </span>
          )}
        </div>
      </div>

      {/* Oración interactiva con palabras clickeables */}
      <div
        onMouseUp={handleMouseUp}
        className="p-2.5 rounded-lg bg-muted/30 border border-border/50 text-sm leading-relaxed"
      >
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium mb-1.5 select-none flex items-center justify-between gap-2 flex-wrap">
          <span>Haz clic en cualquier palabra para ocultarla o quitarla:</span>
          {tokens.length > 1 && (
            <span className="text-[9px] text-muted-foreground/75 normal-case">
              (Puedes elegir varias palabras en cualquier posición · Shift+clic para rango)
            </span>
          )}
        </p>
        <div className="flex flex-wrap items-baseline gap-x-1 gap-y-1.5 pt-0.5">
          {tokens.map((tok) => {
            const isSelected = selectedSet.has(tok.id);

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
                        : "Clic para añadir al Cloze"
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
          {hiddenCount > 0 && (
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold lowercase">
              ✓ {hiddenCount} {hiddenCount === 1 ? "" : ""}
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
