export interface EjemploCarta {
  en: string;
  es: string;
  ipa?: string;
  palabra_oculta?: string;
}

export interface CartaAnki {
  frente: string;
  ipa?: string;
  reverso: string;
  palabra_clave?: string;
  ejemplos?: EjemploCarta[];
  ejemplo_ingles?: string;
  ejemplo_espanol?: string;
  termino_imagen: string;
  url_imagen?: string;
  sin_imagen?: boolean;
  categoria: string;
  observacion?: string;
  incluir_cloze?: boolean;
  ejemplos_cloze?: boolean[];
  incluir_escritura?: boolean;
  palabra_escritura?: string;
  nivel_cefr?: "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | string;
  idioma?: string;
}

export function separarPalabraEIpa(frente?: string): {
  palabra: string;
  ipa: string;
} {
  const raw = (frente || "").trim();
  if (!raw) return { palabra: "", ipa: "" };

  const ipaMatches: string[] = [];
  const regex = /\(\s*(\/[^)]+\/)\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    if (match[1]) ipaMatches.push(match[1].trim());
  }

  const ipa = ipaMatches.join(" ").trim();
  const palabra = raw.replace(/\s*\(\s*\/[^)]+\/\s*\)/g, "").trim() || raw;
  return { palabra, ipa };
}

export function extraerPalabraEscritura(frente?: string): string {
  if (!frente) return "";
  return frente
    .replace(/\(\s*\/[^)]+\/\s*\)/g, "")
    .replace(/\(.*?\)/g, "")
    .replace(/\*+/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export interface PexelsFoto {
  id: number;
  preview: string;
  medium: string;
  large: string;
  alt: string;
  photographer?: string;
}

export function normalizarEjemplos(c: Partial<CartaAnki>): EjemploCarta[] {
  if (Array.isArray(c.ejemplos) && c.ejemplos.length > 0) {
    return c.ejemplos.map((ex) => ({
      en: ex.en || "",
      es: (ex.es || "").replace(/\[|\]/g, ""),
      ipa: ex.ipa || "",
      palabra_oculta: ex.palabra_oculta || "",
    }));
  }
  const enList = (c.ejemplo_ingles || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  const esList = (c.ejemplo_espanol || "")
    .split("|")
    .map((s) => s.trim().replace(/\[|\]/g, ""));
  const count = Math.max(enList.length, esList.length);
  if (count === 0) return [{ en: "", es: "", ipa: "", palabra_oculta: "" }];
  return Array.from({ length: count }).map((_, idx) => ({
    en: enList[idx] || "",
    es: esList[idx] || "",
    ipa: "",
    palabra_oculta: "",
  }));
}

export const NIVELES_CEFR = [
  {
    id: "A1",
    label: "A1",
    desc: "Esencial",
    color: "text-emerald-700 dark:text-emerald-300",
    bg: "bg-emerald-500/10 dark:bg-emerald-500/20",
    border: "border-emerald-500/30",
  },
  {
    id: "A2",
    label: "A2",
    desc: "Básico",
    color: "text-teal-700 dark:text-teal-300",
    bg: "bg-teal-500/10 dark:bg-teal-500/20",
    border: "border-teal-500/30",
  },
  {
    id: "B1",
    label: "B1",
    desc: "Intermedio",
    color: "text-blue-700 dark:text-blue-300",
    bg: "bg-blue-500/10 dark:bg-blue-500/20",
    border: "border-blue-500/30",
  },
  {
    id: "B2",
    label: "B2",
    desc: "Intermedio Alto",
    color: "text-purple-700 dark:text-purple-300",
    bg: "bg-purple-500/10 dark:bg-purple-500/20",
    border: "border-purple-500/30",
  },
  {
    id: "C1",
    label: "C1",
    desc: "Avanzado",
    color: "text-amber-700 dark:text-amber-300",
    bg: "bg-amber-500/10 dark:bg-amber-500/20",
    border: "border-amber-500/30",
  },
  {
    id: "C2",
    label: "C2",
    desc: "Raro / Maestría",
    color: "text-rose-700 dark:text-rose-300",
    bg: "bg-rose-500/10 dark:bg-rose-500/20",
    border: "border-rose-500/30",
  },
];

export const CATEGORIAS_VALIDAS = [
  "Vocabulario",
  "Phrasal Verbs",
  "Falsos Amigos",
  "Verbos Irregulares",
  "Gramatica y Teoria",
  "Expresiones Nativas",
  "Colocaciones",
  "Speaking",
  "Otros",
];
