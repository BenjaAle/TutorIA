import { Layers, Play, Plus, Sparkles, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { type FlashcardResumen } from "./types";
import { useLanguage } from "../../context/LanguageContext";

interface FlashcardDeckOverviewProps {
  resumen: FlashcardResumen | null;
  cargando: boolean;
  onIniciarSesion: (categoria: string, incluirTodas?: boolean) => void;
  onNuevaCarta: () => void;
}

export default function FlashcardDeckOverview({
  resumen,
  cargando,
  onIniciarSesion,
  onNuevaCarta,
}: FlashcardDeckOverviewProps) {
  const { langConfig } = useLanguage();

  if (cargando && !resumen) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-32 rounded-2xl bg-muted/50 border border-border" />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="h-24 rounded-xl bg-muted/40 border border-border" />
          <div className="h-24 rounded-xl bg-muted/40 border border-border" />
        </div>
      </div>
    );
  }

  const totalNotas = resumen?.total_notas || 0;
  const pendientesHoy = resumen?.pendientes_hoy || 0;
  const nuevas = resumen?.nuevas || 0;
  const aprendiendo = resumen?.aprendiendo || 0;
  const repaso = resumen?.repaso || 0;
  const categorias = resumen?.categorias || [];

  if (totalNotas === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/60 p-8 sm:p-12 text-center space-y-4">
        <div className="mx-auto size-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
          <Layers className="size-7" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h3 className="font-serif text-xl font-semibold text-foreground">
            Aún no tienes flashcards en {langConfig.name}
          </h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Crea cartas desde tus Chats, Historias o Speaking usando{" "}
            <strong className="text-foreground">Guardar en TutorIA</strong>, o
            crea tu primera carta manual aquí mismo.
          </p>
        </div>
        <Button onClick={onNuevaCarta} className="gap-2">
          <Plus className="size-4" />
          Crear primera carta
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Tarjeta principal del mazo global */}
      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                Mazo principal · FSRS
              </span>
              <span className="text-xs text-muted-foreground">
                • {totalNotas} {totalNotas === 1 ? "carta" : "cartas"}
              </span>
            </div>
            <h2 className="font-serif text-2xl font-bold text-foreground">
              {langConfig.deckName}
            </h2>
          </div>

          <div className="flex flex-wrap gap-2">
            {pendientesHoy > 0 ? (
              <Button
                size="lg"
                onClick={() => onIniciarSesion("", false)}
                className="gap-2 flex-1 sm:flex-initial"
              >
                <Play className="size-4 fill-current" />
                Estudiar ahora ({pendientesHoy})
              </Button>
            ) : (
              <Button
                size="lg"
                variant="secondary"
                onClick={() => onIniciarSesion("", true)}
                className="gap-2 flex-1 sm:flex-initial"
              >
                <RotateCcw className="size-4" />
                Práctica libre
              </Button>
            )}
            <Button
              size="lg"
              variant="outline"
              onClick={onNuevaCarta}
              className="gap-1.5"
            >
              <Plus className="size-4" />
              <span className="hidden sm:inline">Nueva carta</span>
            </Button>
          </div>
        </div>

        {/* Contadores estilo Anki */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-4 pt-4 border-t border-border/70">
          <div className="rounded-xl bg-blue-500/10 border border-blue-500/20 px-3 py-2.5 text-center">
            <p className="text-xl sm:text-2xl font-bold text-blue-600 dark:text-blue-400">
              {nuevas}
            </p>
            <p className="text-[11px] font-medium text-muted-foreground">
              Nuevas
            </p>
          </div>
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-3 py-2.5 text-center">
            <p className="text-xl sm:text-2xl font-bold text-amber-600 dark:text-amber-400">
              {aprendiendo}
            </p>
            <p className="text-[11px] font-medium text-muted-foreground">
              Aprendiendo
            </p>
          </div>
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3 py-2.5 text-center">
            <p className="text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {repaso}
            </p>
            <p className="text-[11px] font-medium text-muted-foreground">
              Repaso
            </p>
          </div>
        </div>

        {pendientesHoy === 0 && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-3 flex items-center gap-2.5 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200">
            <Sparkles className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              ¡Al día por hoy! No tienes repasos vencidos en {langConfig.name}.
            </span>
          </div>
        )}
      </div>

      {/* Submazos por categoría */}
      {categorias.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
            Submazos por categoría
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {categorias.map((cat) => {
              const tienePendientes = cat.pendientes_hoy > 0;
              return (
                <button
                  key={cat.categoria}
                  type="button"
                  onClick={() =>
                    onIniciarSesion(cat.categoria, !tienePendientes)
                  }
                  className={cn(
                    "group text-left rounded-xl border bg-card p-4 transition-all cursor-pointer flex items-center justify-between gap-3",
                    tienePendientes
                      ? "border-border hover:border-primary/60 hover:bg-primary/[0.03] shadow-2xs"
                      : "border-border/70 opacity-85 hover:opacity-100 hover:border-border",
                  )}
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-sm sm:text-base text-foreground truncate group-hover:text-primary transition-colors">
                      {cat.categoria}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {cat.total_notas}{" "}
                      {cat.total_notas === 1 ? "carta" : "cartas"}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 text-xs font-semibold tabular-nums">
                    <span
                      className="text-blue-600 dark:text-blue-400"
                      title="Nuevas"
                    >
                      {cat.nuevas}
                    </span>
                    <span
                      className="text-amber-600 dark:text-amber-400"
                      title="Aprendiendo"
                    >
                      {cat.aprendiendo}
                    </span>
                    <span
                      className="text-emerald-600 dark:text-emerald-400"
                      title="Repaso"
                    >
                      {cat.repaso}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
