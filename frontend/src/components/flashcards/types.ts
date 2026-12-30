import { resolveBackendUrl } from "../../lib/api";

export interface FlashcardEjemplo {
  en: string;
  es: string;
  ipa?: string;
  palabra_oculta?: string;
  audio_url?: string;
}

export interface FlashcardEstadoResumen {
  estado_id: number;
  tipo_tarjeta: "reconocimiento" | "escritura" | string;
  estado: "new" | "learning" | "review" | "relearning" | string;
  due_at: string | null;
  reps: number;
  lapses: number;
}

export interface FlashcardData {
  id: number;
  user_id: string;
  idioma: string;
  categoria: string;
  frente: string;
  ipa: string;
  reverso: string;
  ejemplos: FlashcardEjemplo[];
  nota_uso: string;
  nivel_cefr: string;
  termino_imagen: string;
  imagen_url: string;
  sin_imagen: boolean;
  imagen_buscada: boolean;
  audio_frente_url: string;
  ocultar_ejemplos: boolean;
  incluir_escritura: boolean;
  palabra_escritura: string;
  anki_note_id?: number | null;
  creada_en?: string | null;
  estados?: FlashcardEstadoResumen[];
}

export interface FlashcardSesionItem {
  estado_id: number;
  flashcard_id: number;
  tipo_tarjeta: "reconocimiento" | "escritura";
  estado: "new" | "learning" | "review" | "relearning";
  reps: number;
  lapses: number;
  due_at: string | null;
  ultimo_repaso: string | null;
  preview_intervalos: Record<string, string>;
  flashcard: FlashcardData;
}

export interface FlashcardCategoriaResumen {
  categoria: string;
  total_notas: number;
  pendientes_hoy: number;
  nuevas: number;
  aprendiendo: number;
  repaso: number;
}

export interface FlashcardResumen {
  idioma: string;
  total_notas: number;
  pendientes_hoy: number;
  nuevas: number;
  aprendiendo: number;
  repaso: number;
  categorias: FlashcardCategoriaResumen[];
}

export type DiffChar = {
  char: string;
  status: "good" | "bad" | "missed";
};

export function simularCorreccionEscritura(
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
      if (ca.toLowerCase() === cb.toLowerCase()) {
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

  return {
    typed,
    expected,
    exacto: a.toLowerCase() === b.toLowerCase() && b.length > 0,
  };
}

let activeAudio: HTMLAudioElement | null = null;

export function reproducirAudioFlashcard(
  audioUrl?: string,
  fallbackText?: string,
  locale = "en-US",
): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if (window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }

  const resolved = resolveBackendUrl(audioUrl);
  if (resolved) {
    const audio = new Audio(resolved);
    activeAudio = audio;
    audio.play().catch(() => {
      reproducirTTSNavegador(fallbackText, locale);
    });
    return;
  }

  reproducirTTSNavegador(fallbackText, locale);
}

function reproducirTTSNavegador(texto?: string, locale = "en-US") {
  const limpio = (texto || "")
    .replace(/\*+/g, "")
    .replace(/\[|\]/g, "")
    .trim();
  if (!window.speechSynthesis || !limpio) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(limpio);
  utterance.lang = locale;
  utterance.rate = 0.92;
  window.speechSynthesis.speak(utterance);
}
