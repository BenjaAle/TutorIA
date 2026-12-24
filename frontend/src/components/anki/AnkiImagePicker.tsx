import {
  Check,
  Image as ImageIcon,
  ImageOff,
  Loader2,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/field";
import { cn } from "@/lib/utils";
import { type CartaAnki, type PexelsFoto } from "./types";

export interface AnkiImagePickerProps {
  card?: CartaAnki;
  currentIndex: number;
  imageError?: { index: number; termino: string; mensaje: string } | null;
  fotosDisponibles: PexelsFoto[];
  buscandoFotos: boolean;
  onTerminoChange: (nuevoTermino: string) => void;
  onBuscar: (termino: string, forzar?: boolean) => void;
  onToggleSinImagen: () => void;
  onSelectFoto: (foto: PexelsFoto) => void;
}

export default function AnkiImagePicker({
  card,
  currentIndex,
  imageError,
  fotosDisponibles,
  buscandoFotos,
  onTerminoChange,
  onBuscar,
  onToggleSinImagen,
  onSelectFoto,
}: AnkiImagePickerProps) {
  return (
    <div className="rounded-lg border border-border p-3.5 bg-muted/20 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <ImageIcon className="size-3.5 text-primary" />
          <Label
            htmlFor="anki-pexels"
            className="text-xs font-semibold mb-0 cursor-pointer"
          >
            Elige una foto para tu carta
          </Label>
          {imageError && imageError.index === currentIndex && (
            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
              ⚠️ No encontrada
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleSinImagen}
          className={cn(
            "text-[11px] font-medium px-2 py-0.5 rounded border transition-colors flex items-center gap-1 cursor-pointer",
            card?.sin_imagen
              ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30"
              : "bg-background text-muted-foreground hover:text-foreground border-border hover:bg-muted",
          )}
        >
          <ImageOff className="size-3" />
          {card?.sin_imagen ? "Omitida (Sin imagen)" : "Quitar imagen"}
        </button>
      </div>

      <div className="flex gap-2">
        <Input
          id="anki-pexels"
          value={card?.termino_imagen || ""}
          onChange={(e) => onTerminoChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onBuscar(card?.termino_imagen || "", true);
            }
          }}
          disabled={Boolean(card?.sin_imagen)}
          placeholder="Buscar en inglés (ej. apple, sunset, dog)..."
          className={cn(
            "h-8 text-xs flex-1",
            imageError &&
              imageError.index === currentIndex &&
              "border-amber-500 focus-visible:ring-amber-500 bg-amber-500/10",
          )}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={
            Boolean(card?.sin_imagen) ||
            buscandoFotos ||
            !card?.termino_imagen?.trim()
          }
          onClick={() => onBuscar(card?.termino_imagen || "", true)}
          className="h-8 px-2.5 text-xs shrink-0 cursor-pointer"
          title="Buscar en Pexels"
        >
          {buscandoFotos ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Search className="size-3.5 mr-1" />
          )}
          Buscar
        </Button>
      </div>

      {/* Miniaturas de selección */}
      {!card?.sin_imagen && (
        <div className="pt-0.5">
          {buscandoFotos ? (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 pt-1">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="aspect-4/3 rounded-md bg-muted animate-pulse border border-border/60"
                />
              ))}
            </div>
          ) : fotosDisponibles.length > 0 ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                {/*<span>Elige una foto para tu carta:</span>*/}
                {/*
                <span className="font-medium text-foreground/70">
                  {fotosDisponibles.length} encontradas
                </span>
                */}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {fotosDisponibles.slice(0, 6).map((foto) => {
                  const estaSeleccionada =
                    card?.url_imagen === foto.medium ||
                    (!card?.url_imagen &&
                      fotosDisponibles[0]?.medium === foto.medium);

                  return (
                    <button
                      key={foto.id}
                      type="button"
                      onClick={() => onSelectFoto(foto)}
                      className={cn(
                        "group relative aspect-4/3 rounded-md overflow-hidden border transition-all cursor-pointer text-left focus:outline-hidden",
                        estaSeleccionada
                          ? "ring-2 ring-primary border-primary shadow-xs"
                          : "border-border hover:border-primary/50 opacity-70 hover:opacity-100",
                      )}
                      title={foto.alt || "Seleccionar imagen"}
                    >
                      <img
                        src={foto.preview || foto.medium}
                        alt={foto.alt}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                      {estaSeleccionada && (
                        <div className="absolute top-1 right-1 bg-primary text-primary-foreground rounded-full p-0.5 shadow-xs">
                          <Check className="size-2.5 stroke-[3]" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : card?.termino_imagen?.trim() ? (
            <p className="text-[11px] text-muted-foreground py-1 text-center italic">
              No se encontraron fotos para "{card.termino_imagen}". Prueba con
              otra palabra clave en inglés.
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
