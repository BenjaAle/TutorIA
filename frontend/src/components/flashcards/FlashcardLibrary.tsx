import { useState, useEffect, useCallback } from "react";
import {
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/field";
import { CATEGORIAS_VALIDAS, NIVELES_CEFR } from "../anki/types";
import { useLanguage } from "../../context/LanguageContext";
import { type FlashcardData, reproducirAudioFlashcard } from "./types";

interface FlashcardLibraryProps {
  refreshKey: number;
  onEditarCarta: (fc: FlashcardData) => void;
  onNuevaCarta: () => void;
  onEliminarCarta: (flashcardId: number) => Promise<void>;
}

export default function FlashcardLibrary({
  refreshKey,
  onEditarCarta,
  onNuevaCarta,
  onEliminarCarta,
}: FlashcardLibraryProps) {
  const { language, langConfig } = useLanguage();
  const [busqueda, setBusqueda] = useState("");
  const [categoria, setCategoria] = useState("todas");
  const [cefr, setCefr] = useState("todos");
  const [cartas, setCartas] = useState<FlashcardData[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [cargando, setCargando] = useState(true);

  const cargar = useCallback(
    async (offset = 0, append = false) => {
      setCargando(true);
      try {
        const params = new URLSearchParams({
          idioma: language,
          offset: String(offset),
          limite: "40",
        });
        if (busqueda.trim()) params.set("q", busqueda.trim());
        if (categoria !== "todas") params.set("categoria", categoria);
        if (cefr !== "todos") params.set("cefr", cefr);

        const res = await fetch(`/api/flashcards/lista?${params.toString()}`);
        const data = await res.json();
        const lista: FlashcardData[] = data.flashcards || [];
        setCartas((prev) => (append ? [...prev, ...lista] : lista));
        setTotal(data.total || 0);
        setHasMore(Boolean(data.has_more));
      } catch (err) {
        console.error("Error cargando biblioteca de flashcards:", err);
      } finally {
        setCargando(false);
      }
    },
    [language, busqueda, categoria, cefr],
  );

  useEffect(() => {
    const timer = setTimeout(() => cargar(0, false), 220);
    return () => clearTimeout(timer);
  }, [cargar, refreshKey]);

  return (
    <div className="space-y-4">
      {/* Filtros y búsqueda */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar palabra, significado o nota..."
            className="pl-9"
          />
        </div>
        <div className="flex gap-2">
          <Select
            value={categoria}
            onChange={(e) => setCategoria(e.target.value)}
            className="w-full sm:w-44"
          >
            <option value="todas">Todas las categorías</option>
            {CATEGORIAS_VALIDAS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select
            value={cefr}
            onChange={(e) => setCefr(e.target.value)}
            className="w-28 shrink-0"
          >
            <option value="todos">CEFR</option>
            {NIVELES_CEFR.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </Select>
          <Button onClick={onNuevaCarta} className="shrink-0 gap-1.5">
            <Plus className="size-4" />
            <span className="hidden sm:inline">Nueva</span>
          </Button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground px-0.5">
        {total} {total === 1 ? "carta encontrada" : "cartas encontradas"}
      </p>

      {cargando && cartas.length === 0 ? (
        <div className="flex justify-center py-12">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : cartas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No se encontraron cartas con esos filtros.
        </div>
      ) : (
        <div className="space-y-2.5">
          {cartas.map((fc) => (
            <div
              key={fc.id}
              className="rounded-xl border border-border bg-card p-3.5 sm:p-4 flex items-start justify-between gap-3 hover:border-border/90 transition-colors"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center flex-wrap gap-2">
                  <span className="font-serif font-bold text-base text-foreground">
                    {fc.frente}
                  </span>
                  {fc.ipa && (
                    <span className="font-mono text-xs text-muted-foreground">
                      {fc.ipa}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      reproducirAudioFlashcard(
                        fc.audio_frente_url,
                        fc.frente,
                        langConfig.locale,
                      )
                    }
                    className="inline-flex items-center justify-center size-6 rounded-full bg-muted hover:bg-muted/80 text-primary cursor-pointer"
                    title="Escuchar"
                  >
                    <Volume2 className="size-3" />
                  </button>
                </div>

                <p className="text-xs sm:text-sm text-foreground/85 line-clamp-2 whitespace-pre-wrap">
                  {fc.reverso}
                </p>

                <div className="flex items-center flex-wrap gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
                  <span className="px-2 py-0.5 rounded-full bg-muted/70">
                    {fc.categoria}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-muted/70 font-semibold">
                    {fc.nivel_cefr}
                  </span>
                  {fc.incluir_escritura && (
                    <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                      ✍️ Escritura
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onEditarCarta(fc)}
                  title="Editar"
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  onClick={async () => {
                    if (!confirm(`¿Eliminar "${fc.frente}"?`)) return;
                    await onEliminarCarta(fc.id);
                    setCartas((prev) => prev.filter((c) => c.id !== fc.id));
                    setTotal((t) => Math.max(0, t - 1));
                  }}
                  title="Eliminar"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))}

          {hasMore && (
            <div className="pt-2 flex justify-center">
              <Button
                variant="outline"
                onClick={() => cargar(cartas.length, true)}
                disabled={cargando}
                className="gap-2"
              >
                {cargando && <Loader2 className="size-4 animate-spin" />}
                Cargar más
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
