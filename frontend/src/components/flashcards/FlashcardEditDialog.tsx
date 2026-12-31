import { useState, useEffect } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/field";
import AnkiImagePicker from "../anki/AnkiImagePicker";
import {
  CATEGORIAS_VALIDAS,
  NIVELES_CEFR,
  type PexelsFoto,
} from "../anki/types";
import { useLanguage } from "../../context/LanguageContext";
import { type FlashcardData, type FlashcardEjemplo } from "./types";

interface FlashcardEditDialogProps {
  isOpen: boolean;
  onClose: () => void;
  cartaEditar: FlashcardData | null; // null = crear nueva carta manual
  onSaved: (fc: FlashcardData) => void;
}

export default function FlashcardEditDialog({
  isOpen,
  onClose,
  cartaEditar,
  onSaved,
}: FlashcardEditDialogProps) {
  const { language } = useLanguage();
  const [frente, setFrente] = useState("");
  const [ipa, setIpa] = useState("");
  const [reverso, setReverso] = useState("");
  const [categoria, setCategoria] = useState("Vocabulario");
  const [nivelCefr, setNivelCefr] = useState("B1");
  const [notaUso, setNotaUso] = useState("");
  const [ejemplos, setEjemplos] = useState<FlashcardEjemplo[]>([
    { en: "", es: "", ipa: "" },
  ]);
  const [terminoImagen, setTerminoImagen] = useState("");
  const [imagenUrl, setImagenUrl] = useState("");
  const [sinImagen, setSinImagen] = useState(false);
  const [ocultarEjemplos, setOcultarEjemplos] = useState(true);
  const [incluirEscritura, setIncluirEscritura] = useState(false);
  const [palabraEscritura, setPalabraEscritura] = useState("");

  const [fotosPexels, setFotosPexels] = useState<PexelsFoto[]>([]);
  const [buscandoFotos, setBuscandoFotos] = useState(false);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setFotosPexels([]);
    if (cartaEditar) {
      const terminoInicial =
        cartaEditar.termino_imagen || cartaEditar.frente || "";
      setFrente(cartaEditar.frente || "");
      setIpa(cartaEditar.ipa || "");
      setReverso(cartaEditar.reverso || "");
      setCategoria(cartaEditar.categoria || "Vocabulario");
      setNivelCefr(cartaEditar.nivel_cefr || "B1");
      setNotaUso(cartaEditar.nota_uso || "");
      setEjemplos(
        cartaEditar.ejemplos && cartaEditar.ejemplos.length > 0
          ? cartaEditar.ejemplos
          : [{ en: "", es: "", ipa: "" }],
      );
      setTerminoImagen(terminoInicial);
      setImagenUrl(cartaEditar.imagen_url || "");
      setSinImagen(Boolean(cartaEditar.sin_imagen));
      setOcultarEjemplos(Boolean(cartaEditar.ocultar_ejemplos));
      setIncluirEscritura(Boolean(cartaEditar.incluir_escritura));
      setPalabraEscritura(
        cartaEditar.palabra_escritura || cartaEditar.frente || "",
      );

      if (!cartaEditar.sin_imagen && terminoInicial.trim()) {
        void buscarFotos(terminoInicial);
      }
    } else {
      setFrente("");
      setIpa("");
      setReverso("");
      setCategoria("Vocabulario");
      setNivelCefr("B1");
      setNotaUso("");
      setEjemplos([{ en: "", es: "", ipa: "" }]);
      setTerminoImagen("");
      setImagenUrl("");
      setSinImagen(false);
      setOcultarEjemplos(true);
      setIncluirEscritura(false);
      setPalabraEscritura("");
    }
  }, [isOpen, cartaEditar]);

  const buscarFotos = async (terminoOverride?: string) => {
    const q = (terminoOverride ?? (terminoImagen || frente)).trim();
    if (!q) return;
    setBuscandoFotos(true);
    try {
      const res = await fetch(
        `/api/pexels/buscar?query=${encodeURIComponent(q)}&per_page=8`,
      );
      if (res.ok) {
        const data = await res.json();
        setFotosPexels(data.fotos || data.photos || []);
      } else {
        setFotosPexels([]);
      }
    } catch (e) {
      console.error("Error buscando en Pexels:", e);
      setFotosPexels([]);
    } finally {
      setBuscandoFotos(false);
    }
  };

  const handleGuardar = async () => {
    if (!frente.trim() || !reverso.trim()) {
      alert("Debes completar al menos el Frente y el Reverso.");
      return;
    }
    setGuardando(true);
    try {
      const ejemplosValidos = ejemplos.filter((e) => e.en.trim());
      if (cartaEditar) {
        const res = await fetch(`/api/flashcards/${cartaEditar.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            frente: frente.trim(),
            ipa: ipa.trim(),
            reverso: reverso.trim(),
            categoria,
            nivel_cefr: nivelCefr,
            nota_uso: notaUso.trim(),
            ejemplos: ejemplosValidos,
            termino_imagen: terminoImagen.trim(),
            imagen_url: sinImagen ? "" : imagenUrl.trim(),
            sin_imagen: sinImagen,
            ocultar_ejemplos: ocultarEjemplos,
            incluir_escritura: incluirEscritura,
            palabra_escritura: palabraEscritura.trim() || frente.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok || data.error) {
          alert(data.error || "No se pudo actualizar la carta.");
          return;
        }
        onSaved(data.flashcard);
        onClose();
      } else {
        const res = await fetch(`/api/flashcards/guardar?idioma=${language}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: 0,
            forzar_sin_imagen: true,
            ocultar_ejemplos: ocultarEjemplos,
            cartas: [
              {
                frente: frente.trim(),
                ipa: ipa.trim(),
                reverso: reverso.trim(),
                categoria,
                nivel_cefr: nivelCefr,
                observacion: notaUso.trim(),
                ejemplos: ejemplosValidos,
                termino_imagen: terminoImagen.trim() || frente.trim(),
                url_imagen: sinImagen ? "" : imagenUrl.trim(),
                sin_imagen: sinImagen,
                ocultar_ejemplos: ocultarEjemplos,
                incluir_escritura: incluirEscritura,
                palabra_escritura: palabraEscritura.trim() || frente.trim(),
                idioma: language,
              },
            ],
          }),
        });
        const data = await res.json();
        if (!res.ok || data.error || !data.flashcards?.length) {
          alert(data.error || "No se pudo crear la carta.");
          return;
        }
        onSaved(data.flashcards[0]);
        onClose();
      }
    } catch {
      alert("Error de conexión al guardar la carta.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="inset-0 top-0 left-0 translate-x-0 translate-y-0 w-screen max-w-none sm:max-w-none h-[100dvh] max-h-[100dvh] rounded-none border-0 ring-0 gap-0 md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-[calc(100%-2rem)] md:max-w-2xl md:h-[90dvh] md:max-h-[90dvh] md:rounded-xl md:border md:border-border md:shadow-lg bg-background flex flex-col p-0 overflow-hidden">
        <DialogHeader className="border-b border-border px-5 py-3.5 pr-11 shrink-0">
          <DialogTitle className="font-serif text-xl font-semibold">
            {cartaEditar ? "Editar flashcard" : "Nueva flashcard"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Si modificas el frente o los ejemplos, los audios MP3 se regenerarán
            automáticamente.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="fc-frente">Frente (Concepto)</Label>
              <Input
                id="fc-frente"
                value={frente}
                onChange={(e) => setFrente(e.target.value)}
                placeholder="Ej: Cut off"
              />
            </div>
            <div>
              <Label htmlFor="fc-ipa">Pronunciación (IPA)</Label>
              <Input
                id="fc-ipa"
                className="font-mono text-sm"
                value={ipa}
                onChange={(e) => setIpa(e.target.value)}
                placeholder={language === "pt" ? "/obɾiˈɡadu/" : "/kʌt ɔːf/"}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="fc-reverso">Reverso (Significado)</Label>
            <Textarea
              id="fc-reverso"
              rows={2}
              value={reverso}
              onChange={(e) => setReverso(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="fc-cat">Categoría</Label>
              <Select
                id="fc-cat"
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
              >
                {CATEGORIAS_VALIDAS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="fc-cefr">Nivel CEFR</Label>
              <Select
                id="fc-cefr"
                value={nivelCefr}
                onChange={(e) => setNivelCefr(e.target.value)}
              >
                {NIVELES_CEFR.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label} — {n.desc}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Switches rápidos */}
          <div className="grid sm:grid-cols-2 gap-2.5">
            <label className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/25 px-3 py-2 text-xs cursor-pointer">
              <span className="font-medium">Ocultar ejemplos (spoiler)</span>
              <input
                type="checkbox"
                checked={ocultarEjemplos}
                onChange={(e) => setOcultarEjemplos(e.target.checked)}
                className="accent-primary"
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/25 px-3 py-2 text-xs cursor-pointer">
              <span className="font-medium">Incluir tarjeta de escritura</span>
              <input
                type="checkbox"
                checked={incluirEscritura}
                onChange={(e) => setIncluirEscritura(e.target.checked)}
                className="accent-primary"
              />
            </label>
          </div>

          {incluirEscritura && (
            <div>
              <Label htmlFor="fc-write">Texto esperado en escritura</Label>
              <Input
                id="fc-write"
                value={palabraEscritura}
                onChange={(e) => setPalabraEscritura(e.target.value)}
                placeholder={frente}
              />
            </div>
          )}

          {/* Ejemplos */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="mb-0">Ejemplos</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs gap-1"
                onClick={() =>
                  setEjemplos((prev) => [...prev, { en: "", es: "", ipa: "" }])
                }
              >
                <Plus className="size-3" />
                Agregar ejemplo
              </Button>
            </div>
            {ejemplos.map((ex, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-border/70 bg-muted/20 p-2.5 space-y-2"
              >
                <div className="flex items-center gap-1.5">
                  <Input
                    value={ex.en}
                    placeholder="Oración en idioma objetivo..."
                    onChange={(e) =>
                      setEjemplos((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, en: e.target.value } : item,
                        ),
                      )
                    }
                  />
                  {ejemplos.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="text-destructive shrink-0"
                      onClick={() =>
                        setEjemplos((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
                <Input
                  value={ex.es}
                  placeholder="Traducción al español..."
                  onChange={(e) =>
                    setEjemplos((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, es: e.target.value } : item,
                      ),
                    )
                  }
                />
                <Input
                  value={ex.ipa || ""}
                  className="font-mono text-xs"
                  placeholder="IPA del ejemplo (opcional)..."
                  onChange={(e) =>
                    setEjemplos((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, ipa: e.target.value } : item,
                      ),
                    )
                  }
                />
              </div>
            ))}
          </div>

          <div>
            <Label htmlFor="fc-nota">Nota de uso / Matices</Label>
            <Textarea
              id="fc-nota"
              rows={2}
              value={notaUso}
              onChange={(e) => setNotaUso(e.target.value)}
            />
          </div>

          {/* Vista previa de la imagen actual + Selector de imagen Pexels */}
          {!sinImagen && imagenUrl && (
            <div className="rounded-lg border border-border overflow-hidden bg-muted/20 flex items-center gap-3 p-2">
              <img
                src={imagenUrl}
                alt={terminoImagen || frente}
                className="h-14 w-20 rounded-md object-cover shrink-0 border border-border/60"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-foreground">
                  Imagen actual de la carta
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Elige una nueva foto abajo para reemplazarla o pulsa "Quitar
                  imagen".
                </p>
              </div>
            </div>
          )}

          <AnkiImagePicker
            card={{
              frente,
              reverso,
              categoria,
              termino_imagen: terminoImagen,
              url_imagen: imagenUrl,
              sin_imagen: sinImagen,
            }}
            currentIndex={0}
            fotosDisponibles={fotosPexels}
            buscandoFotos={buscandoFotos}
            onTerminoChange={(val) => setTerminoImagen(val)}
            onBuscar={(termino) => buscarFotos(termino)}
            onToggleSinImagen={() => {
              setSinImagen((prev) => {
                const next = !prev;
                if (next) setImagenUrl("");
                return next;
              });
            }}
            onSelectFoto={(foto) => {
              setImagenUrl(foto.medium);
              setSinImagen(false);
            }}
          />
        </div>

        <DialogFooter className="m-0 border-t border-border px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-background shrink-0 flex-row justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={guardando}>
            Cancelar
          </Button>
          <Button onClick={handleGuardar} disabled={guardando} className="gap-2">
            {guardando && <Loader2 className="size-4 animate-spin" />}
            {cartaEditar ? "Guardar cambios" : "Crear carta"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
