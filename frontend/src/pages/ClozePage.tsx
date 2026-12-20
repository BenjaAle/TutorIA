import { useState, useEffect, useRef, useMemo } from "react";
import {
  Loader2,
  Sparkles,
  Puzzle,
  BookOpen,
  Trash2,
  Lightbulb,
  PartyPopper,
  Volume2,
  Brain,
  Languages,
  Check,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  RefreshCw,
  Search,
  Shuffle,
  Clock,
  Flame,
  CalendarCheck,
  Library,
  RotateCcw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import ModalAnki, { type CartaAnki } from "../components/ModalAnki";
import { useLanguage } from "../context/LanguageContext";

type Token =
  | { type: "text"; val: string }
  | { type: "input"; val: string; id: number };

interface Oracion {
  id: number;
  ingles: string;
  espanol: string;
  palabra_oculta?: string;
  ipa?: string;
  nivel_srs?: number;
  aciertos?: number;
  fallos?: number;
}

type Source = "anki" | "ia";
type PracticeMode = "para_hoy" | "recientes" | "dificiles" | "aleatorio" | "todos";
type Status = "idle" | "correct" | "wrong";

interface RepasoStats {
  pistas_usadas: number;
  total_letras: number;
  errores: number;
  vio_respuesta: boolean;
}

function getClozeDetails(
  frase: string,
  palabra_oculta?: string,
): { tokens: Token[]; answerMap: Record<number, string> } {
  if (!frase) return { tokens: [], answerMap: {} };

  // Limpiar cualquier corchete residual de la oración y de la palabra oculta
  const cleanFrase = frase.replace(/\[|\]/g, "").trim();
  const rawOculta = (palabra_oculta || "").replace(/\[|\]/g, "").trim();

  // 1. Array de palabras/frases a ocultar (soporta múltiples términos separados por coma y acentos Unicode)
  const edgePunctRegex = /^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu;
  let wordsToHide: string[] = [];
  if (rawOculta) {
    if (rawOculta.includes(",")) {
      wordsToHide = rawOculta
        .split(",")
        .map((w) => w.replace(edgePunctRegex, "").trim())
        .filter(Boolean);
    } else {
      const limpia = rawOculta.replace(edgePunctRegex, "").trim();
      if (limpia) wordsToHide = [limpia];
    }
  }

  // 2. Fallback inteligente si no hay palabra oculta
  if (wordsToHide.length === 0) {
    const preposiciones = [
      "in",
      "on",
      "at",
      "to",
      "into",
      "for",
      "with",
      "about",
      "of",
      "from",
      "by",
      "onto",
    ];
    const palabras = cleanFrase.split(" ");
    const found = palabras.find((w) =>
      preposiciones.includes(w.toLowerCase().replace(/[^a-z]/g, "")),
    );
    if (found) {
      wordsToHide.push(found.replace(/[^a-zA-Z]/g, ""));
    } else {
      const midWord = palabras[Math.max(0, Math.floor(palabras.length / 2))];
      if (midWord) {
        wordsToHide.push(midWord.replace(/[^a-zA-Z]/g, ""));
      }
    }
  }

  wordsToHide = wordsToHide.filter((w) => w.length > 0);
  wordsToHide.sort((a, b) => b.length - a.length);
  if (wordsToHide.length === 0)
    return { tokens: [{ type: "text", val: cleanFrase }], answerMap: {} };

  // 3. Crear regex Unicode de palabra completa (funciona con inglés y acentos de portugués como ã, õ, ç, é, ê)
  const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regexPattern = `(?<![\\p{L}\\p{N}])(${wordsToHide.map(escapeRegex).join("|")})(?![\\p{L}\\p{N}])`;
  const regex = new RegExp(regexPattern, "giu");

  let match;
  let lastIndex = 0;
  let idCounter = 0;
  const tokens: Token[] = [];
  const answerMap: Record<number, string> = {};

  while ((match = regex.exec(cleanFrase)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        type: "text",
        val: cleanFrase.substring(lastIndex, match.index),
      });
    }

    const matchedPhrase = match[0];
    if (/\s+/.test(matchedPhrase)) {
      const parts = matchedPhrase.split(/(\s+)/);
      for (const part of parts) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          tokens.push({ type: "text", val: part });
        } else {
          const punctMatch = part.match(/^([\p{L}\p{N}'-]+)([^\p{L}\p{N}'-]*)$/u);
          if (punctMatch && punctMatch[2]) {
            const wordOnly = punctMatch[1];
            const punct = punctMatch[2];
            tokens.push({ type: "input", val: wordOnly, id: idCounter });
            answerMap[idCounter] = wordOnly;
            idCounter++;
            tokens.push({ type: "text", val: punct });
          } else {
            tokens.push({ type: "input", val: part, id: idCounter });
            answerMap[idCounter] = part;
            idCounter++;
          }
        }
      }
    } else {
      tokens.push({ type: "input", val: matchedPhrase, id: idCounter });
      answerMap[idCounter] = matchedPhrase;
      idCounter++;
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < cleanFrase.length) {
    tokens.push({ type: "text", val: cleanFrase.substring(lastIndex) });
  }

  if (tokens.length === 0) {
    tokens.push({ type: "text", val: cleanFrase });
  }

  return { tokens, answerMap };
}

function playAudio(text: string, locale = "en-US") {
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale;
    window.speechSynthesis.speak(utterance);
  }
}

interface ClozeFocusCardProps {
  exercise: Oracion;
  source: Source;
  isLast: boolean;
  onComplete: (id: number, stats: RepasoStats) => void;
  onNext: () => void;
  onDelete: (id: number) => void;
  onSaveToAnki: (frente: string, reverso: string, ejer: Oracion) => void;
}

function ClozeFocusCard({
  exercise,
  source,
  isLast,
  onComplete,
  onNext,
  onDelete,
  onSaveToAnki,
}: ClozeFocusCardProps) {
  const { langConfig } = useLanguage();
  const { tokens, answerMap } = useMemo(
    () => getClozeDetails(exercise.ingles, exercise.palabra_oculta),
    [exercise.ingles, exercise.palabra_oculta],
  );

  const totalLetras = useMemo(() => {
    const sum = Object.values(answerMap).reduce(
      (acc, w) => acc + (w || "").trim().length,
      0,
    );
    return Math.max(1, sum);
  }, [answerMap]);

  const [userInputs, setUserInputs] = useState<Record<number, string>>({});
  const [status, setStatus] = useState<Status>("idle");
  const [showTranslation, setShowTranslation] = useState(true);
  const [showIpa, setShowIpa] = useState(false);
  const [wrongTokens, setWrongTokens] = useState<number[]>([]);

  // Contadores silenciosos para el mini-SRS en segundo plano
  const pistasRef = useRef(0);
  const erroresRef = useRef(0);
  const vioRespuestaRef = useRef(false);
  const registradoRef = useRef(false);

  // Enfocar automáticamente el primer hueco al cargar el ejercicio
  useEffect(() => {
    const firstId = Object.keys(answerMap)
      .map(Number)
      .sort((a, b) => a - b)[0];
    if (firstId !== undefined) {
      const timer = setTimeout(() => {
        const el = document.getElementById(
          `cloze-input-${exercise.id}-${firstId}`,
        );
        el?.focus();
      }, 40);
      return () => clearTimeout(timer);
    }
  }, [exercise.id, answerMap]);

  // Permitir avanzar con Enter una vez completado el ejercicio
  useEffect(() => {
    if (status !== "correct") return;
    const handleEnterNext = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", handleEnterNext);
    return () => window.removeEventListener("keydown", handleEnterNext);
  }, [status, onNext]);

  const finalizarEjercicio = () => {
    setStatus("correct");
    setWrongTokens([]);
    playAudio(exercise.ingles, langConfig.locale);

    if (!registradoRef.current) {
      registradoRef.current = true;
      onComplete(exercise.id, {
        pistas_usadas: pistasRef.current,
        total_letras: totalLetras,
        errores: erroresRef.current,
        vio_respuesta: vioRespuestaRef.current,
      });
    }
  };

  const check = () => {
    if (status === "correct") {
      onNext();
      return;
    }

    let allCorrect = true;
    const errors: number[] = [];

    Object.keys(answerMap).forEach((key) => {
      const id = Number(key);
      const expected = (answerMap[id] || "").toLowerCase().trim();
      const actual = (userInputs[id] || "").toLowerCase().trim();
      if (actual !== expected) {
        allCorrect = false;
        errors.push(id);
      }
    });

    if (allCorrect) {
      finalizarEjercicio();
    } else {
      erroresRef.current += 1;
      setStatus("wrong");
      setWrongTokens(errors);
      if (errors.length > 0) {
        const firstWrong = errors.sort((a, b) => a - b)[0];
        document
          .getElementById(`cloze-input-${exercise.id}-${firstWrong}`)
          ?.focus();
      }
    }
  };

  const handleHint = () => {
    const allIds = Object.keys(answerMap)
      .map(Number)
      .sort((a, b) => a - b);
    if (allIds.length === 0) return;

    let targetId: number | null = null;
    let nextVal = "";

    for (const id of allIds) {
      const expected = answerMap[id] || "";
      const current = (userInputs[id] || "").trim();

      if (current.toLowerCase() === expected.toLowerCase()) {
        continue;
      }

      let matchLen = 0;
      while (
        matchLen < current.length &&
        matchLen < expected.length &&
        current[matchLen].toLowerCase() === expected[matchLen].toLowerCase()
      ) {
        matchLen++;
      }

      const nextLen = Math.min(expected.length, matchLen + 1);
      nextVal = expected.substring(0, nextLen);
      targetId = id;
      break;
    }

    if (targetId !== null) {
      pistasRef.current += 1;
      setUserInputs((prev) => ({ ...prev, [targetId!]: nextVal }));
      setStatus("idle");
      setWrongTokens((prev) => prev.filter((id) => id !== targetId));

      setTimeout(() => {
        const el = document.getElementById(
          `cloze-input-${exercise.id}-${targetId}`,
        );
        el?.focus();
      }, 10);
    }
  };

  const handleRevealAnswer = () => {
    vioRespuestaRef.current = true;
    const filled: Record<number, string> = {};
    Object.keys(answerMap).forEach((key) => {
      const id = Number(key);
      filled[id] = answerMap[id];
    });
    setUserInputs(filled);
    finalizarEjercicio();
  };

  const triggerSaveToAnki = () => {
    let frenteHTML = "";
    let palabrasSecretas = "";
    tokens.forEach((tok) => {
      if (tok.type === "text") frenteHTML += tok.val;
      else {
        frenteHTML += "____";
        if (palabrasSecretas.length > 0) palabrasSecretas += ", ";
        palabrasSecretas += tok.val;
      }
    });

    if (!palabrasSecretas) palabrasSecretas = "Palabras Clave";
    onSaveToAnki(frenteHTML, palabrasSecretas, exercise);
  };

  const handleInputChange = (id: number, val: string) => {
    if (status !== "idle") setStatus("idle");

    if (val.includes(" ")) {
      const words = val.split(/\s+/).filter(Boolean);
      if (words.length > 1) {
        const allIds = Object.keys(answerMap)
          .map(Number)
          .sort((a, b) => a - b);
        const currentIdx = allIds.indexOf(id);
        const nextInputs = { ...userInputs };

        words.forEach((w, offset) => {
          const targetId = allIds[currentIdx + offset];
          if (targetId !== undefined) {
            nextInputs[targetId] = w;
          }
        });
        setUserInputs(nextInputs);

        setTimeout(() => {
          const nextTargetId = allIds[currentIdx + words.length];
          if (nextTargetId !== undefined) {
            const el = document.getElementById(
              `cloze-input-${exercise.id}-${nextTargetId}`,
            );
            el?.focus();
          }
        }, 10);
        return;
      }
    }

    setUserInputs((prev) => ({ ...prev, [id]: val }));
  };

  const handleInputKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    id: number,
  ) => {
    const allIds = Object.keys(answerMap)
      .map(Number)
      .sort((a, b) => a - b);
    const currentIdx = allIds.indexOf(id);

    if (e.key === " " || e.key === "Spacebar") {
      if ((userInputs[id] || "").trim().length > 0) {
        e.preventDefault();
        const nextId = allIds[currentIdx + 1];
        if (nextId !== undefined) {
          document
            .getElementById(`cloze-input-${exercise.id}-${nextId}`)
            ?.focus();
        }
      }
    } else if (e.key === "Backspace") {
      if (!userInputs[id] || userInputs[id].length === 0) {
        const prevId = allIds[currentIdx - 1];
        if (prevId !== undefined) {
          document
            .getElementById(`cloze-input-${exercise.id}-${prevId}`)
            ?.focus();
        }
      }
    } else if (e.key === "ArrowRight") {
      const input = e.currentTarget;
      if (input.selectionStart === input.value.length) {
        const nextId = allIds[currentIdx + 1];
        if (nextId !== undefined) {
          document
            .getElementById(`cloze-input-${exercise.id}-${nextId}`)
            ?.focus();
        }
      }
    } else if (e.key === "ArrowLeft") {
      const input = e.currentTarget;
      if (input.selectionStart === 0) {
        const prevId = allIds[currentIdx - 1];
        if (prevId !== undefined) {
          document
            .getElementById(`cloze-input-${exercise.id}-${prevId}`)
            ?.focus();
        }
      }
    }
  };

  return (
    <div
      className={cn(
        "rounded-2xl border bg-card p-6 md:p-8 transition-colors shadow-sm relative",
        status === "correct"
          ? "border-emerald-500/40 bg-emerald-500/5 dark:bg-emerald-500/10"
          : status === "wrong"
            ? "border-destructive/40"
            : "border-border",
      )}
    >
      {/* Cabecera de la tarjeta */}
      <div className="flex items-center justify-between gap-2 mb-5">
        <div className="flex items-center gap-2">
          <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium">
            <span
              className={
                source === "anki" ? "text-blue-500" : "text-orange-500"
              }
            >
              {source === "anki" ? "Anki" : "IA"}
            </span>
          </span>
          <button
            type="button"
            onClick={() => setShowTranslation((s) => !s)}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors font-medium cursor-pointer"
          >
            <Languages className="size-3.5" />
            {showTranslation ? "Ocultar traducción" : "Ver traducción"}
          </button>
        </div>

        <button
          type="button"
          onClick={() => onDelete(exercise.id)}
          className="text-muted-foreground/60 hover:text-destructive transition-colors p-1 rounded-md cursor-pointer"
          title="Eliminar este ejercicio"
        >
          <Trash2 className="size-4" />
        </button>
      </div>

      {/* Traducción de contexto */}
      {showTranslation && (
        <p className="mb-6 text-base md:text-lg font-medium text-muted-foreground border-l-2 border-primary/40 pl-3.5 leading-relaxed">
          {exercise.espanol}
        </p>
      )}

      {/* Oración interactiva */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          check();
        }}
        className="font-serif text-2xl leading-[2.2] md:text-[26px] mb-7"
      >
        {tokens.map((tok, i) => {
          if (tok.type === "text") {
            return (
              <span
                key={i}
                className={
                  status === "correct"
                    ? "text-emerald-600 dark:text-emerald-400 font-medium"
                    : "text-foreground"
                }
              >
                {tok.val}
              </span>
            );
          }

          const id = tok.id;
          const isWrong = wrongTokens.includes(id);
          return (
            <input
              key={i}
              id={`cloze-input-${exercise.id}-${id}`}
              aria-label="Hueco del ejercicio"
              value={userInputs[id] || ""}
              onChange={(e) => handleInputChange(id, e.target.value)}
              onKeyDown={(e) => handleInputKeyDown(e, id)}
              readOnly={status === "correct"}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              style={{
                width: `${Math.max((answerMap[id] || "").length, 3) + 1.5}ch`,
              }}
              className={cn(
                "border-b-2 bg-transparent px-1 mx-1 text-center font-sans font-medium outline-none transition-colors inline-block text-[0.88em]",
                status === "correct" &&
                  "border-emerald-500 text-emerald-600 dark:text-emerald-400",
                isWrong && "border-destructive text-destructive",
                status === "idle" &&
                  !isWrong &&
                  "border-border hover:border-primary/50 focus:border-primary focus:bg-primary/5",
              )}
            />
          );
        })}
        <button type="submit" className="hidden" aria-hidden="true" />
      </form>

      {/* Pie de acciones */}
      <div className="pt-4 border-t border-border/60 flex flex-wrap items-center justify-between gap-3">
        {status !== "correct" ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleHint}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-2.5 py-1.5 rounded-lg hover:bg-muted transition-colors cursor-pointer"
              >
                <Lightbulb className="size-3.5" /> Dar una pista
              </button>
              <button
                type="button"
                onClick={handleRevealAnswer}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-2.5 py-1.5 rounded-lg hover:bg-muted transition-colors cursor-pointer"
              >
                <Eye className="size-3.5" /> Ver respuesta
              </button>
              {status === "wrong" && (
                <span className="text-xs text-destructive font-medium">
                  Vuelve a intentarlo
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={check}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-foreground text-background text-sm font-medium hover:bg-foreground/90 transition-colors active:scale-[0.98] cursor-pointer"
            >
              <Check className="size-4" />
              Comprobar
            </button>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1 text-sm">
                <PartyPopper className="size-4" /> ¡Correcto!
              </span>
              <button
                type="button"
                onClick={() => playAudio(exercise.ingles, langConfig.locale)}
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground font-medium px-2 py-1 rounded-md hover:bg-muted transition-colors cursor-pointer"
              >
                <Volume2 className="size-3.5" /> Escuchar
              </button>
              {exercise.ipa && (
                <button
                  type="button"
                  onClick={() => setShowIpa((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1 font-medium px-2.5 py-1 rounded-full transition-colors cursor-pointer",
                    showIpa
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                  aria-expanded={showIpa}
                >
                  <span>🗣️ IPA</span>
                </button>
              )}
              {source === "ia" && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    triggerSaveToAnki();
                  }}
                  className="inline-flex items-center gap-1 text-fuchsia-600 hover:text-fuchsia-500 font-medium px-2 py-1 rounded-md hover:bg-fuchsia-500/10 transition-colors cursor-pointer"
                >
                  <Brain className="size-3.5" /> Añadir a Anki
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onNext}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors active:scale-[0.98] cursor-pointer"
            >
              {isLast ? "Finalizar ronda" : "Siguiente"}
              <ArrowRight className="size-4" />
            </button>
          </>
        )}
      </div>

      {status === "correct" && showIpa && exercise.ipa && (
        <div className="mt-3 font-mono text-xs md:text-sm text-muted-foreground bg-muted/40 px-3 py-2 rounded-lg border border-border/50 break-words">
          {exercise.ipa}
        </div>
      )}
    </div>
  );
}

export default function ClozePage() {
  const { language, langConfig } = useLanguage();
  const [oraciones, setOraciones] = useState<Oracion[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [generando, setGenerando] = useState(false);

  const [source, setSource] = useState<Source>("anki");
  const [mode, setMode] = useState<PracticeMode>("para_hoy");
  const [roundSize, setRoundSize] = useState<number>(10);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [totalCount, setTotalCount] = useState(0);
  const [totalParaHoy, setTotalParaHoy] = useState(0);
  const [totalDificiles, setTotalDificiles] = useState(0);
  const [hasMore, setHasMore] = useState(false);

  // Estado de la ronda actual (1 ejercicio a la vez)
  const [currentIndex, setCurrentIndex] = useState(0);
  const [roundFinished, setRoundFinished] = useState(false);
  const [completedIds, setCompletedIds] = useState<Set<number>>(new Set());
  const [reinforceIds, setReinforceIds] = useState<Set<number>>(new Set());

  const [error, setError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [cartasAExportar, setCartasAExportar] = useState<CartaAnki[]>([]);

  // Debounce de búsqueda para la biblioteca
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    cargarOraciones(false);
  }, [source, language, mode, roundSize, debouncedQuery]);

  const cargarOraciones = async (append = false) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setCurrentIndex(0);
      setRoundFinished(false);
      setCompletedIds(new Set());
      setReinforceIds(new Set());
    }
    setError(null);

    try {
      const limite = mode === "todos" ? 20 : roundSize;
      const offset = append ? oraciones.length : 0;
      const params = new URLSearchParams({
        origen: source,
        idioma: language,
        modo: mode,
        limite: String(limite),
        offset: String(offset),
      });
      if (mode === "todos" && debouncedQuery) {
        params.set("q", debouncedQuery);
      }

      const res = await fetch(`/ejercicios/cloze?${params.toString()}`);
      if (!res.ok) throw new Error("Error en la petición de ejercicios.");
      const data = await res.json();
      if (data.error) throw new Error(data.error);

      const nuevas: Oracion[] = data.oraciones || [];
      setOraciones((prev) => (append ? [...prev, ...nuevas] : nuevas));
      setTotalCount(data.total ?? nuevas.length);
      setTotalParaHoy(data.total_para_hoy ?? 0);
      setTotalDificiles(data.total_dificiles ?? 0);
      setHasMore(Boolean(data.has_more));
    } catch (e: any) {
      setError("Error cargando ejercicios: " + e.message);
      if (!append) setOraciones([]);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  const generarConIA = async () => {
    setGenerando(true);
    try {
      const res = await fetch(`/ejercicios/generar_cloze?idioma=${language}`, {
        method: "POST",
      });
      const data = await res.json();
      if (data.exito) {
        if (source === "ia") await cargarOraciones(false);
        else setSource("ia");
      } else {
        alert(data.error);
      }
    } catch (e) {
      alert("Error al conectar con IA.");
    } finally {
      setGenerando(false);
    }
  };

  const handleRegistrarRepaso = async (id: number, stats: RepasoStats) => {
    setCompletedIds((prev) => new Set(prev).add(id));

    try {
      const res = await fetch(`/ejercicios/cloze/${id}/registrar_repaso`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(stats),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.necesita_refuerzo) {
          setReinforceIds((prev) => new Set(prev).add(id));
        }
      }
    } catch (e) {
      console.error("Error registrando repaso Cloze:", e);
    }
  };

  const handleNextExercise = () => {
    if (currentIndex < oraciones.length - 1) {
      setCurrentIndex((idx) => idx + 1);
    } else {
      setRoundFinished(true);
    }
  };

  const handlePrevExercise = () => {
    if (currentIndex > 0) {
      setCurrentIndex((idx) => idx - 1);
    }
  };

  const handleReinforceRound = () => {
    const aReforzar = oraciones.filter((o) => reinforceIds.has(o.id));
    if (aReforzar.length === 0) return;
    setOraciones(aReforzar);
    setCurrentIndex(0);
    setRoundFinished(false);
    setCompletedIds(new Set());
    setReinforceIds(new Set());
  };

  const handleEliminar = async (id: number) => {
    const confirm = window.confirm(
      "¿Seguro que deseas eliminar permanentemente este ejercicio?",
    );
    if (!confirm) return;

    try {
      const res = await fetch(`/ejercicios/cloze/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (data.exito) {
        setOraciones((prev) => {
          const next = prev.filter((o) => o.id !== id);
          if (currentIndex >= next.length && next.length > 0) {
            setCurrentIndex(next.length - 1);
          }
          return next;
        });
        setTotalCount((c) => Math.max(0, c - 1));
      } else {
        alert(data.error);
      }
    } catch (e) {
      alert("Error eliminando ejercicio: " + e);
    }
  };

  const handleSaveToAnki = (frente: string, reverso: string, ejer: Oracion) => {
    setCartasAExportar([
      {
        frente,
        reverso,
        ejemplos: [
          {
            en: ejer.ingles,
            es: ejer.espanol,
            ipa: ejer.ipa || "",
            palabra_oculta: ejer.palabra_oculta || "",
          },
        ],
        ejemplo_ingles: ejer.ingles,
        ejemplo_espanol: ejer.espanol,
        termino_imagen: reverso,
        categoria: "Vocabulario",
      },
    ]);
    setIsModalOpen(true);
  };

  const tabs: { id: Source; label: string; icon: any }[] = [
    {
      id: "anki",
      label: "De tus cartas Anki",
      icon: BookOpen,
    },
    {
      id: "ia",
      label: "Generados con IA",
      icon: Sparkles,
    },
  ];

  const practiceModes: {
    id: PracticeMode;
    label: string;
    icon: any;
    badge?: number;
  }[] = [
    {
      id: "para_hoy",
      label: "Para hoy",
      icon: CalendarCheck,
      badge: totalParaHoy > 0 ? totalParaHoy : undefined,
    },
    {
      id: "recientes",
      label: "Recientes",
      icon: Clock,
    },
    {
      id: "dificiles",
      label: "Difíciles",
      icon: Flame,
      badge: totalDificiles > 0 ? totalDificiles : undefined,
    },
    {
      id: "aleatorio",
      label: "Aleatorio",
      icon: Shuffle,
    },
    {
      id: "todos",
      label: "Biblioteca",
      icon: Library,
      badge: totalCount > 0 ? totalCount : undefined,
    },
  ];

  const currentExercise = oraciones[currentIndex];
  const progressPercent =
    oraciones.length > 0
      ? Math.round(
          ((roundFinished ? oraciones.length : currentIndex) /
            oraciones.length) *
            100,
        )
      : 0;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background font-sans">
      <main className="flex-1 overflow-y-auto relative flex flex-col bg-background">
        <header className="flex items-center gap-3 border-b border-border pl-16 pr-4 py-3 md:px-8 md:py-4 bg-background z-10 sticky top-0">
          <div className="min-w-0 flex-1 flex flex-col">
            <h2 className="truncate font-serif text-2xl font-bold md:text-3xl flex items-center gap-2">
              Ejercicios Cloze
            </h2>
            <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
              Completa las palabras faltantes según el contexto de la traducción
              en español.
            </p>
          </div>
        </header>

        <div className="px-4 py-6 md:px-8 max-w-3xl mx-auto w-full flex-1 flex flex-col">
          {/* Pestañas de origen (Anki / IA) */}
          <div
            role="tablist"
            aria-label="Origen de los ejercicios"
            className="flex gap-6 border-b border-border"
          >
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={source === id}
                onClick={() => setSource(id)}
                className={cn(
                  "-mb-px flex items-center gap-2 border-b-2 pb-3 text-[15px] transition-colors cursor-pointer",
                  source === id
                    ? "border-primary font-semibold text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-4" /> {label}
              </button>
            ))}
          </div>

          {source === "ia" && (
            <div className="mt-5 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center shadow-sm">
              <div className="flex-1">
                <h3 className="font-medium text-foreground text-sm">
                  Crear ejercicios con IA
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  La IA creará ejercicios basados en tus conversaciones recientes.
                </p>
              </div>
              <button
                onClick={generarConIA}
                disabled={generando}
                className="inline-flex h-9 px-4 items-center justify-center gap-2 rounded-md bg-foreground text-background text-xs font-medium transition-colors hover:bg-foreground/90 disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap active:scale-95 shadow-sm cursor-pointer"
              >
                {generando ? (
                  <Loader2 className="animate-spin size-3.5" />
                ) : (
                  <Sparkles className="size-3.5" />
                )}
                {generando ? "Analizando chats..." : "Generar ejercicios"}
              </button>
            </div>
          )}

          {/* Barra de modos y tamaño de ronda */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {practiceModes.map(({ id, label, icon: Icon, badge }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer",
                    mode === id
                      ? "bg-foreground text-background border-foreground shadow-xs"
                      : "bg-card text-muted-foreground border-border hover:text-foreground hover:border-foreground/30",
                  )}
                >
                  <Icon className="size-3.5" />
                  <span>{label}</span>
                  {badge !== undefined && (
                    <span
                      className={cn(
                        "px-1.5 py-0.2 rounded-full text-[10px] font-semibold tabular-nums",
                        mode === id
                          ? "bg-background/20 text-background"
                          : "bg-muted text-foreground/80",
                      )}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {mode !== "todos" && (
              <div className="flex items-center gap-2">
                <div className="inline-flex items-center rounded-lg border border-border bg-card p-0.5 text-xs">
                  {[5, 10, 15].map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setRoundSize(size)}
                      className={cn(
                        "px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer tabular-nums",
                        roundSize === size
                          ? "bg-muted text-foreground font-semibold"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                      title={`Ronda de ${size} ejercicios`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => cargarOraciones(false)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted/50 transition-colors cursor-pointer"
                  title="Cargar nueva ronda"
                >
                  <RefreshCw className="size-3.5" />
                  <span className="hidden sm:inline">Nueva ronda</span>
                </button>
              </div>
            )}
          </div>

          {/* Buscador en modo Biblioteca */}
          {mode === "todos" && (
            <div className="mt-4 relative">
              <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por frase, traducción o palabra oculta..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-border bg-card text-sm outline-none focus:border-primary transition-colors"
              />
            </div>
          )}

          {/* Contenido principal */}
          {loading ? (
            <div className="mt-16 flex flex-col items-center text-muted-foreground">
              <Loader2 className="size-8 animate-spin mb-4 text-primary/50" />
              <p className="text-sm">Cargando ejercicios...</p>
            </div>
          ) : error ? (
            <div className="mt-12 p-4 border border-destructive/50 bg-destructive/10 text-destructive rounded-lg text-center text-sm">
              {error}
            </div>
          ) : mode === "todos" ? (
            /* VISTA BIBLIOTECA (paginada para buscar / gestionar) */
            oraciones.length === 0 ? (
              <div className="mt-12 p-8 border border-border bg-card rounded-xl text-center flex flex-col items-center">
                <Library className="size-8 text-muted-foreground/40 mb-3" />
                <p className="text-sm text-muted-foreground">
                  {debouncedQuery
                    ? "No se encontraron ejercicios con esa búsqueda."
                    : "Aún no tienes ejercicios guardados en esta sección."}
                </p>
              </div>
            ) : (
              <div className="mt-6 space-y-2.5 pb-12">
                {oraciones.map((ej) => (
                  <div
                    key={ej.id}
                    className="rounded-xl border border-border bg-card p-4 flex items-start justify-between gap-4 hover:border-foreground/20 transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-serif text-base text-foreground leading-snug">
                        {ej.ingles.replace(/\[|\]/g, "")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {ej.espanol}
                      </p>
                      {ej.ipa && (
                        <details className="pt-0.5">
                          <summary className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground hover:text-foreground cursor-pointer select-none list-none">
                            🗣️ IPA
                          </summary>
                          <p className="mt-1 font-mono text-[11px] text-muted-foreground bg-muted/40 px-2 py-1 rounded border border-border/40 break-words">
                            {ej.ipa}
                          </p>
                        </details>
                      )}
                      {ej.palabra_oculta && (
                        <div className="pt-1 flex flex-wrap gap-1.5">
                          {ej.palabra_oculta
                            .split(",")
                            .map((w) => w.trim())
                            .filter(Boolean)
                            .map((w, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-primary/10 text-primary border border-primary/20"
                              >
                                {w}
                              </span>
                            ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => playAudio(ej.ingles, langConfig.locale)}
                        className="p-1.5 text-muted-foreground hover:text-foreground rounded-md hover:bg-muted transition-colors cursor-pointer"
                        title="Escuchar"
                      >
                        <Volume2 className="size-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEliminar(ej.id)}
                        className="p-1.5 text-muted-foreground hover:text-destructive rounded-md hover:bg-destructive/10 transition-colors cursor-pointer"
                        title="Eliminar ejercicio"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>
                ))}

                {hasMore && (
                  <div className="pt-3 flex justify-center">
                    <button
                      type="button"
                      onClick={() => cargarOraciones(true)}
                      disabled={loadingMore}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-card text-xs font-medium hover:bg-muted transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {loadingMore && (
                        <Loader2 className="size-3.5 animate-spin" />
                      )}
                      Cargar más
                    </button>
                  </div>
                )}
              </div>
            )
          ) : oraciones.length === 0 ? (
            /* ESTADOS VACÍOS EN MODOS DE PRÁCTICA */
            totalCount === 0 ? (
              <div className="mt-12 p-8 border border-border bg-card rounded-xl text-center flex flex-col items-center">
                <div className="bg-muted size-16 rounded-full flex items-center justify-center mb-4">
                  <Puzzle className="size-8 text-muted-foreground/50" />
                </div>
                <h3 className="text-lg font-medium mb-2 text-foreground">
                  El cofre está vacío
                </h3>
                <p className="text-muted-foreground text-sm max-w-xs">
                  {source === "anki"
                    ? "Extrae vocabulario de tus conversaciones en los chats a tus mazos de Anki para que aparezcan aquí."
                    : "No tienes ejercicios IA creados. ¡Presiona el botón superior para crear algunos ahora!"}
                </p>
              </div>
            ) : mode === "para_hoy" ? (
              <div className="mt-12 p-8 border border-emerald-500/30 bg-emerald-500/5 rounded-2xl text-center flex flex-col items-center space-y-4">
                <div className="bg-emerald-500/15 size-14 rounded-full flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <PartyPopper className="size-7" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-lg font-semibold text-foreground">
                    ¡Estás al día por hoy!
                  </h3>
                  <p className="text-sm text-muted-foreground max-w-sm">
                    Ya repasaste todos los ejercicios pendientes. Si quieres
                    seguir practicando, puedes iniciar una ronda extra.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setMode("aleatorio")}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-foreground text-background text-xs font-medium hover:bg-foreground/90 transition-colors cursor-pointer"
                  >
                    <Shuffle className="size-3.5" /> Practicar ronda aleatoria
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("recientes")}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-border bg-card text-foreground text-xs font-medium hover:bg-muted transition-colors cursor-pointer"
                  >
                    <Clock className="size-3.5" /> Repasar recientes
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-12 p-8 border border-border bg-card rounded-xl text-center flex flex-col items-center space-y-3">
                <Flame className="size-8 text-muted-foreground/40" />
                <h3 className="text-base font-medium text-foreground">
                  No hay ejercicios marcados como difíciles
                </h3>
                <p className="text-xs text-muted-foreground max-w-xs">
                  Los ejercicios donde uses varias pistas o falles aparecerán
                  aquí automáticamente para reforzarlos.
                </p>
                <button
                  type="button"
                  onClick={() => setMode("para_hoy")}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-foreground text-background text-xs font-medium hover:bg-foreground/90 transition-colors cursor-pointer"
                >
                  Ir a Para hoy
                </button>
              </div>
            )
          ) : roundFinished ? (
            /* PANTALLA DE CIERRE DE RONDA */
            <div className="mt-10 p-8 border border-border bg-card rounded-2xl text-center flex flex-col items-center space-y-5 shadow-sm">
              <div className="bg-emerald-500/15 size-16 rounded-full flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <PartyPopper className="size-8" />
              </div>
              <div className="space-y-1">
                <h3 className="font-serif text-2xl font-bold text-foreground">
                  ¡Ronda completada!
                </h3>
                <p className="text-sm text-muted-foreground">
                  Completaste{" "}
                  <span className="font-semibold text-foreground tabular-nums">
                    {completedIds.size}
                  </span>{" "}
                  de {oraciones.length} ejercicios en esta sesión.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                {reinforceIds.size > 0 && (
                  <button
                    type="button"
                    onClick={handleReinforceRound}
                    className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-primary/40 bg-primary/10 text-primary text-sm font-medium hover:bg-primary/15 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="size-4" />
                    Reforzar los que costaron más ({reinforceIds.size})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => cargarOraciones(false)}
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-foreground text-background text-sm font-medium hover:bg-foreground/90 transition-colors cursor-pointer"
                >
                  <RefreshCw className="size-4" />
                  Siguiente ronda
                </button>
              </div>
            </div>
          ) : (
            /* MODO PRÁCTICA: 1 EJERCICIO A LA VEZ */
            <div className="mt-7 space-y-5 pb-12">
              {/* Barra de progreso de la ronda */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium tabular-nums">
                    Ejercicio{" "}
                    <span className="text-foreground font-semibold">
                      {currentIndex + 1}
                    </span>{" "}
                    de {oraciones.length}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handlePrevExercise}
                      disabled={currentIndex === 0}
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md hover:bg-muted hover:text-foreground disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="Ejercicio anterior"
                    >
                      <ChevronLeft className="size-3.5" />
                      <span>Anterior</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleNextExercise}
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
                      title="Saltar ejercicio"
                    >
                      <span>
                        {currentIndex === oraciones.length - 1
                          ? "Finalizar"
                          : "Saltar"}
                      </span>
                      <ChevronRight className="size-3.5" />
                    </button>
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted/60">
                  <div
                    className="h-full bg-primary transition-all duration-300 ease-out rounded-full"
                    style={{ width: `${Math.max(4, progressPercent)}%` }}
                  />
                </div>
              </div>

              {/* Tarjeta única enfocada */}
              {currentExercise && (
                <ClozeFocusCard
                  key={currentExercise.id}
                  exercise={currentExercise}
                  source={source}
                  isLast={currentIndex === oraciones.length - 1}
                  onComplete={handleRegistrarRepaso}
                  onNext={handleNextExercise}
                  onDelete={handleEliminar}
                  onSaveToAnki={handleSaveToAnki}
                />
              )}
            </div>
          )}
        </div>
      </main>

      <ModalAnki
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        cartasIniciales={cartasAExportar}
        chatId={0}
        origen="cloze"
      />
    </div>
  );
}
