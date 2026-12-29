import { useState, useEffect, useCallback } from "react";
import { Layers, Library, Loader2, GraduationCap } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "../context/LanguageContext";
import LanguageFlag from "../components/LanguageFlag";
import FlashcardDeckOverview from "../components/flashcards/FlashcardDeckOverview";
import FlashcardStudySession from "../components/flashcards/FlashcardStudySession";
import FlashcardLibrary from "../components/flashcards/FlashcardLibrary";
import FlashcardEditDialog from "../components/flashcards/FlashcardEditDialog";
import {
  type FlashcardData,
  type FlashcardResumen,
  type FlashcardSesionItem,
} from "../components/flashcards/types";

export default function FlashcardsPage() {
  const { language, langConfig } = useLanguage();
  const [tab, setTab] = useState<"estudiar" | "biblioteca">("estudiar");
  const [resumen, setResumen] = useState<FlashcardResumen | null>(null);
  const [cargandoResumen, setCargandoResumen] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  // Estado de sesión activa de repaso
  const [enSesion, setEnSesion] = useState(false);
  const [categoriaSesion, setCategoriaSesion] = useState("");
  const [itemsSesion, setItemsSesion] = useState<FlashcardSesionItem[]>([]);
  const [cargandoSesion, setCargandoSesion] = useState(false);

  // Modal de crear / editar carta
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [cartaEditar, setCartaEditar] = useState<FlashcardData | null>(null);

  const cargarResumen = useCallback(async () => {
    setCargandoResumen(true);
    try {
      const res = await fetch(`/api/flashcards/resumen?idioma=${language}`);
      if (res.ok) {
        const data: FlashcardResumen = await res.json();
        setResumen(data);
      }
    } catch (err) {
      console.error("Error cargando resumen de flashcards:", err);
    } finally {
      setCargandoResumen(false);
    }
  }, [language]);

  // Al cambiar de idioma, salir de cualquier sesión activa y recargar resumen
  useEffect(() => {
    setEnSesion(false);
    setItemsSesion([]);
    cargarResumen();
  }, [language, cargarResumen]);

  const iniciarSesion = async (categoria: string, incluirTodas = false) => {
    setCargandoSesion(true);
    setCategoriaSesion(categoria);
    try {
      const params = new URLSearchParams({
        idioma: language,
        limite: "30",
        nuevas_max: "20",
      });
      if (categoria) params.set("categoria", categoria);
      if (incluirTodas) params.set("incluir_todas", "true");

      const res = await fetch(`/api/flashcards/sesion?${params.toString()}`);
      const data = await res.json();
      const items: FlashcardSesionItem[] = data.items || [];
      if (items.length === 0) {
        alert("No hay cartas disponibles en este mazo.");
        return;
      }
      setItemsSesion(items);
      setEnSesion(true);
    } catch (err) {
      console.error("Error iniciando sesión:", err);
      alert("No se pudo iniciar la sesión de estudio.");
    } finally {
      setCargandoSesion(false);
    }
  };

  const salirDeSesion = () => {
    setEnSesion(false);
    setItemsSesion([]);
    cargarResumen();
    setRefreshKey((k) => k + 1);
  };

  const handleAbrirCrear = () => {
    setCartaEditar(null);
    setEditModalOpen(true);
  };

  const handleAbrirEditar = (fc: FlashcardData) => {
    setCartaEditar(fc);
    setEditModalOpen(true);
  };

  const handleCartaGuardada = (fcActualizada: FlashcardData) => {
    setItemsSesion((prev) =>
      prev.map((it) =>
        it.flashcard_id === fcActualizada.id
          ? { ...it, flashcard: fcActualizada }
          : it,
      ),
    );
    cargarResumen();
    setRefreshKey((k) => k + 1);
  };

  const handleEliminarCarta = async (flashcardId: number) => {
    try {
      const res = await fetch(`/api/flashcards/${flashcardId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        alert("No se pudo eliminar la carta.");
        return;
      }
      cargarResumen();
      setRefreshKey((k) => k + 1);
    } catch {
      alert("Error de conexión al eliminar la carta.");
    }
  };

  return (
    <section className="flex flex-col min-w-0 flex-1 h-full bg-background overflow-hidden">
      {/* Header */}
      <header className="flex items-center justify-between gap-3 border-b border-border pl-16 pr-4 py-3 md:px-8 md:py-4 bg-background shrink-0">
        <div className="min-w-0">
          <h1 className="truncate font-serif text-lg md:text-2xl font-semibold flex items-center gap-2 text-foreground">
            <Layers className="size-5 text-primary shrink-0" aria-hidden="true" />
            <span>Flashcards</span>
            <LanguageFlag lang={langConfig.code} />
          </h1>
          <p className="text-xs text-muted-foreground hidden sm:block">
            Repetición espaciada inteligente (FSRS) · {langConfig.name}
          </p>
        </div>

        {!enSesion && (
          <div className="flex items-center rounded-xl bg-muted/60 p-1 border border-border/60 shrink-0">
            <button
              type="button"
              onClick={() => setTab("estudiar")}
              className={cn(
                "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer",
                tab === "estudiar"
                  ? "bg-card text-foreground shadow-xs font-semibold"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <GraduationCap className="size-3.5" />
              <span>Estudiar</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("biblioteca")}
              className={cn(
                "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer",
                tab === "biblioteca"
                  ? "bg-card text-foreground shadow-xs font-semibold"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Library className="size-3.5" />
              <span>Biblioteca</span>
            </button>
          </div>
        )}
      </header>

      {/* Contenido principal */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-5 md:px-8 md:py-6">
        {cargandoSesion ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground">
            <Loader2 className="size-8 animate-spin text-primary" />
            <p className="text-sm">Preparando tu sesión de estudio...</p>
          </div>
        ) : enSesion ? (
          <FlashcardStudySession
            categoria={categoriaSesion}
            itemsIniciales={itemsSesion}
            onSalir={salirDeSesion}
            onEditarCarta={handleAbrirEditar}
            onEliminarCarta={handleEliminarCarta}
          />
        ) : (
          <div className="max-w-4xl mx-auto">
            {tab === "estudiar" ? (
              <FlashcardDeckOverview
                resumen={resumen}
                cargando={cargandoResumen}
                onIniciarSesion={iniciarSesion}
                onNuevaCarta={handleAbrirCrear}
              />
            ) : (
              <FlashcardLibrary
                refreshKey={refreshKey}
                onEditarCarta={handleAbrirEditar}
                onNuevaCarta={handleAbrirCrear}
                onEliminarCarta={handleEliminarCarta}
              />
            )}
          </div>
        )}
      </div>

      <FlashcardEditDialog
        isOpen={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        cartaEditar={cartaEditar}
        onSaved={handleCartaGuardada}
      />
    </section>
  );
}
