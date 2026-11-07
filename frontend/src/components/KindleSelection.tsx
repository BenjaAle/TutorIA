import { useState, useEffect } from "react";

// Componente Aislado para manejar la selección sin re-renderizar la página
interface KindleSelectionProps {
  onRequestAnki: (
    palabra: string,
    contexto: string,
    traduccionContexto?: string,
  ) => void;
  selector?: string;
}

const KindleSelection = ({
  onRequestAnki,
  selector = ".story-line, .kindle-selectable",
}: KindleSelectionProps) => {
  const [seleccion, setSeleccion] = useState<{
    palabra: string;
    contexto: string;
    traduccionContexto: string;
    rect: DOMRect;
  } | null>(null);

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout>;

    const checkSelection = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) {
        setSeleccion(null);
        return;
      }

      const texto = selection.toString().trim();

      // Obtener nodo donde ocurrió la selección
      const anchorNode = selection.anchorNode;
      if (!anchorNode || !anchorNode.parentElement) {
        setSeleccion(null);
        return;
      }

      const lineaCercana = anchorNode.parentElement.closest(selector);

      // Validar que no sea vacío y esté dentro de un elemento seleccionable
      if (texto.length > 0 && lineaCercana) {
        const contexto =
          lineaCercana.getAttribute("data-en") ||
          lineaCercana.querySelector(".text-en")?.textContent ||
          lineaCercana.textContent?.replace(/^["']|["']$/g, "").trim() ||
          "";
        const traduccionContexto =
          lineaCercana.getAttribute("data-es") || "";
        const range = selection.getRangeAt(0);
        const rect = range.getBoundingClientRect();

        // Evitar que el botón traspase la botonera superior (menú) si existe
        const headerControls = document.querySelector(".story-controls");
        if (headerControls) {
          const headerRect = headerControls.getBoundingClientRect();
          // Si el texto seleccionado sube por encima del borde inferior del header, ocultamos
          if (rect.top < headerRect.bottom) {
            setSeleccion(null);
            return;
          }
        }

        setSeleccion({ palabra: texto, contexto, traduccionContexto, rect });
      } else {
        setSeleccion(null);
      }
    };

    const handleSelectionChange = () => {
      // Debounce para evitar sobrecargar a React mientras arrastra el dedo en mobile
      clearTimeout(timeoutId);
      timeoutId = window.setTimeout(checkSelection, 50);
    };

    // Usar selectionchange es el único método 100% nativo confiable en iOS/Android
    document.addEventListener("selectionchange", handleSelectionChange);

    // Al hacer scroll o resize, recalculamos la posicion en lugar de ocultarlo
    window.addEventListener("scroll", handleSelectionChange, true);
    window.addEventListener("resize", handleSelectionChange);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener("selectionchange", handleSelectionChange);
      window.removeEventListener("scroll", handleSelectionChange, true);
      window.removeEventListener("resize", handleSelectionChange);
    };
  }, []);

  if (!seleccion || !seleccion.rect) return null;

  // Determine if it is a mobile viewport to swap the top/bottom placement to avoid OS native menus
  const isMobile = typeof window !== "undefined" && window.innerWidth <= 768;

  return (
    <div
      className="fixed z-[1000] bg-[#27ae60] text-white px-3 py-1.5 rounded-md text-xs font-bold shadow-md transition-transform hover:scale-105 cursor-pointer"
      style={{
        top: isMobile
          ? `${seleccion.rect.bottom + 15}px`
          : `${Math.max(10, seleccion.rect.top - 40)}px`,
        left: `${Math.max(10, seleccion.rect.left + seleccion.rect.width / 2 - 40)}px`,
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onRequestAnki(
          seleccion.palabra,
          seleccion.contexto,
          seleccion.traduccionContexto,
        );
        setSeleccion(null);
      }}
    >
      🪄 + Anki
    </div>
  );
};

export default KindleSelection;
