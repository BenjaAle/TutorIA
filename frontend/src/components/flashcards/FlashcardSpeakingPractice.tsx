import { useState, useEffect, useRef } from "react";
import {
  AlertCircle,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLanguage } from "../../context/LanguageContext";
import { type FlashcardData, reproducirAudioFlashcard } from "./types";
import KindleSelection from "../KindleSelection";
import ModalAnki, { type CartaAnki } from "../ModalAnki";

interface CorreccionGramaticaBreve {
  original: string;
  correccion: string;
  explicacion: string;
}

interface PalabraPronunciacionBreve {
  palabra: string;
  ipa: string;
  consejo: string;
}

interface PuenteLexicoItem {
  dicho_espanol: string;
  equivalente_ingles: string;
  ipa?: string;
  ejemplo: string;
  ejemplo_espanol?: string;
  explicacion: string;
}

interface EvaluacionSpeakingFlashcard {
  transcription: string;
  score: number;
  uso_termino: {
    usado_correctamente: boolean;
    estado_uso:
      | "excelente"
      | "correcto_con_detalles"
      | "incorrecto"
      | "no_usado";
    comentario: string;
  };
  version_nativa: string;
  pronunciacion_score: number;
  pronunciacion_feedback: string;
  palabras_a_mejorar: PalabraPronunciacionBreve[];
  correcciones_gramatica: CorreccionGramaticaBreve[];
  puentes_lexicos?: PuenteLexicoItem[];
  tip_coach: string;
}

interface FlashcardSpeakingPracticeProps {
  flashcard: FlashcardData;
  onBusyChange?: (busy: boolean) => void;
}

function formatearSegundos(seg: number): string {
  const m = Math.floor(seg / 60);
  const s = seg % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function FlashcardSpeakingPractice({
  flashcard,
  onBusyChange,
}: FlashcardSpeakingPracticeProps) {
  const { language, langConfig } = useLanguage();
  const [abierto, setAbierto] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlayingUser, setIsPlayingUser] = useState(false);
  const [evaluando, setEvaluando] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultado, setResultado] =
    useState<EvaluacionSpeakingFlashcard | null>(null);

  // Estado para crear cartas con + Anki desde "Así lo diría un nativo", Puentes Léxicos y Correcciones
  const [generandoCartaAnki, setGenerandoCartaAnki] = useState(false);
  const [ankiModalOpen, setAnkiModalOpen] = useState(false);
  const [cartasPropuestas, setCartasPropuestas] = useState<CartaAnki[]>([]);
  const [palabrasAgregadas, setPalabrasAgregadas] = useState<string[]>([]);
  const [itemsAgregados, setItemsAgregados] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingItemKey, setPendingItemKey] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const userAudioRef = useRef<HTMLAudioElement | null>(null);
  const mimeTypeRef = useRef<string>("audio/webm");

  const limpiarRecursosAudio = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignorar si ya estaba detenido
      }
    }
    mediaRecorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (userAudioRef.current) {
      userAudioRef.current.pause();
      userAudioRef.current = null;
    }
    setIsPlayingUser(false);
    setIsRecording(false);
    setIsPaused(false);
  };

  // Reiniciar todo al cambiar de flashcard
  useEffect(() => {
    limpiarRecursosAudio();
    setAbierto(false);
    setAudioBlob(null);
    setAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setRecordingSeconds(0);
    setEvaluando(false);
    setErrorMsg(null);
    setResultado(null);
    setGenerandoCartaAnki(false);
    setAnkiModalOpen(false);
    setCartasPropuestas([]);
    setPalabrasAgregadas([]);
    setItemsAgregados(new Set());
    setPendingItemKey(null);
  }, [flashcard.id]);

  // Limpiar al desmontar
  useEffect(() => {
    return () => {
      limpiarRecursosAudio();
    };
  }, []);

  // Notificar al padre si está grabando, evaluando o editando carta para pausar atajos de teclado
  useEffect(() => {
    onBusyChange?.(
      isRecording || evaluando || generandoCartaAnki || ankiModalOpen,
    );
  }, [
    isRecording,
    evaluando,
    generandoCartaAnki,
    ankiModalOpen,
    onBusyChange,
  ]);

  const iniciarGrabacion = async () => {
    setErrorMsg(null);
    setResultado(null);
    if (userAudioRef.current) {
      userAudioRef.current.pause();
      setIsPlayingUser(false);
    }
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      setRecordingSeconds(0);
      setAudioBlob(null);
      setAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });

      let mimeType = "audio/webm";
      if (typeof MediaRecorder !== "undefined") {
        if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
          mimeType = "audio/webm;codecs=opus";
        } else if (MediaRecorder.isTypeSupported("audio/webm")) {
          mimeType = "audio/webm";
        } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
          mimeType = "audio/mp4";
        }
      }
      mimeTypeRef.current = mimeType;

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          setAudioBlob(blob);
          setAudioUrl(url);
        }
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
      };

      recorder.start(200);
      setIsRecording(true);
      setIsPaused(false);
      timerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg(
        "No se pudo acceder al micrófono. Revisa los permisos del navegador.",
      );
      setIsRecording(false);
      setIsPaused(false);
    }
  };

  const togglePausarGrabacion = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;

    if (recorder.state === "recording") {
      try {
        recorder.pause();
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setIsPaused(true);
      } catch {
        // Algunos navegadores antiguos pueden no soportar pause()
      }
    } else if (recorder.state === "paused") {
      try {
        recorder.resume();
        setIsPaused(false);
        timerRef.current = setInterval(() => {
          setRecordingSeconds((s) => s + 1);
        }, 1000);
      } catch {
        // Ignorar si falló resume()
      }
    }
  };

  const detenerGrabacion = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    setIsPaused(false);
  };

  const togglePlayUser = () => {
    if (!audioUrl) return;
    if (!userAudioRef.current || userAudioRef.current.src !== audioUrl) {
      if (userAudioRef.current) userAudioRef.current.pause();
      const audio = new Audio(audioUrl);
      audio.onended = () => setIsPlayingUser(false);
      audio.onpause = () => setIsPlayingUser(false);
      audio.onplay = () => setIsPlayingUser(true);
      userAudioRef.current = audio;
    }
    if (isPlayingUser) {
      userAudioRef.current.pause();
    } else {
      userAudioRef.current.currentTime = 0;
      userAudioRef.current.play().catch(() => setIsPlayingUser(false));
    }
  };

  const evaluarGrabacion = async () => {
    if (!audioBlob || evaluando) return;
    setEvaluando(true);
    setErrorMsg(null);

    try {
      const ext = mimeTypeRef.current.includes("mp4") ? "mp4" : "webm";
      const formData = new FormData();
      formData.append("audio", audioBlob, `practica.${ext}`);
      formData.append("duracion_segundos", String(recordingSeconds));

      const res = await fetch(
        `/api/flashcards/${flashcard.id}/practicar_speaking`,
        {
          method: "POST",
          body: formData,
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.evaluacion) {
        setErrorMsg(
          data.detail || data.error || "No se pudo evaluar tu grabación.",
        );
        return;
      }
      setResultado(data.evaluacion as EvaluacionSpeakingFlashcard);
    } catch {
      setErrorMsg("Error de conexión al evaluar tu grabación.");
    } finally {
      setEvaluando(false);
    }
  };

  const reiniciarIntento = () => {
    if (userAudioRef.current) {
      userAudioRef.current.pause();
      setIsPlayingUser(false);
    }
    setAudioBlob(null);
    setAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setRecordingSeconds(0);
    setResultado(null);
    setErrorMsg(null);
    setPalabrasAgregadas([]);
    setItemsAgregados(new Set());
    setPendingItemKey(null);
  };

  const abrirAnkiDesdePuente = (puente: PuenteLexicoItem, key: string) => {
    const cleanExample = (puente.ejemplo || "").replace(/\[|\]/g, "").trim();
    const cleanWord = (puente.equivalente_ingles || "")
      .replace(/\[|\]/g, "")
      .trim();
    const rawIpa = (puente.ipa || "").trim().replace(/^\/|\/$/g, "").trim();
    const cleanIpa = rawIpa ? `/${rawIpa}/` : "";
    const ejemploEsp =
      puente.ejemplo_espanol && puente.ejemplo_espanol.trim()
        ? puente.ejemplo_espanol.trim()
        : `Dicho en español: "${puente.dicho_espanol}".`;

    setPendingItemKey(key);
    setCartasPropuestas([
      {
        frente: cleanWord,
        ipa: cleanIpa,
        palabra_clave: cleanWord,
        reverso: puente.dicho_espanol,
        ejemplos: cleanExample
          ? [
              {
                en: cleanExample,
                es: ejemploEsp,
                palabra_oculta: cleanWord,
              },
            ]
          : [],
        ejemplo_ingles: cleanExample,
        ejemplo_espanol: cleanExample ? ejemploEsp : "",
        termino_imagen: cleanWord,
        categoria: "Speaking",
        observacion: `Puente léxico (dijiste "${puente.dicho_espanol}"): ${puente.explicacion}`,
      },
    ]);
    setAnkiModalOpen(true);
  };

  const abrirAnkiDesdeCorreccion = (
    corr: CorreccionGramaticaBreve,
    key: string,
  ) => {
    const cleanWordForImage = (corr.correccion || "")
      .replace(/[^a-zA-Z\s]/g, "")
      .trim()
      .split(/\s+/)
      .slice(0, 3)
      .join(" ");

    setPendingItemKey(key);
    setCartasPropuestas([
      {
        frente: corr.correccion,
        reverso: `❌ Error previo: "${corr.original}"\n\n💡 Explicación: ${corr.explicacion}`,
        ejemplo_ingles: "",
        ejemplo_espanol: "",
        termino_imagen: cleanWordForImage || corr.correccion,
        categoria: "Speaking",
      },
    ]);
    setAnkiModalOpen(true);
  };

  const abrirAnkiDesdeSeleccion = async (
    palabra: string,
    contexto: string,
    traduccionContexto: string = "",
  ) => {
    if (generandoCartaAnki) return;
    setGenerandoCartaAnki(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/proponer_carta_unica?idioma=${language}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          palabra,
          contexto,
          traduccion_contexto: traduccionContexto,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error || !data.cartas?.length) {
        setErrorMsg(
          data.error || "No se pudo generar la propuesta de carta con IA.",
        );
        return;
      }
      setPendingItemKey(null);
      setCartasPropuestas(data.cartas);
      setAnkiModalOpen(true);
    } catch {
      setErrorMsg("Error de conexión al proponer la carta.");
    } finally {
      setGenerandoCartaAnki(false);
    }
  };

  const resaltarPalabrasNativas = (texto: string) => {
    const escapado = texto
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    if (palabrasAgregadas.length === 0) return escapado;

    const ordenadas = [...palabrasAgregadas]
      .filter((p) => p.trim().length >= 2)
      .sort((a, b) => b.length - a.length);
    if (ordenadas.length === 0) return escapado;

    const patron = ordenadas
      .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    return escapado.replace(
      new RegExp(`(${patron})`, "gi"),
      '<mark class="bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 px-1 rounded">$1</mark>',
    );
  };

  const estadoUsoBadge = (
    estado: EvaluacionSpeakingFlashcard["uso_termino"]["estado_uso"],
  ) => {
    if (estado === "excelente") {
      return {
        label: "Uso excelente",
        cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
        Icon: CheckCircle2,
      };
    }
    if (estado === "correcto_con_detalles") {
      return {
        label: "Correcto con detalles",
        cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
        Icon: AlertCircle,
      };
    }
    if (estado === "no_usado") {
      return {
        label: "No usaste el término",
        cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
        Icon: XCircle,
      };
    }
    return {
      label: "Uso incorrecto",
      cls: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
      Icon: XCircle,
    };
  };

  return (
    <div className="pt-2 text-left">
      <button
        type="button"
        onClick={() => {
          if (abierto && isRecording) detenerGrabacion();
          setAbierto((v) => !v);
        }}
        className={cn(
          "w-full flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer",
          abierto
            ? "border-primary/40 bg-primary/5 text-primary"
            : "border-border bg-muted/30 hover:bg-muted/60 text-foreground",
        )}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <Mic className="size-4 text-primary shrink-0" aria-hidden="true" />
          <span className="truncate">
            Practicar speaking usando{" "}
            <strong className="font-semibold">"{flashcard.frente}"</strong>
          </span>
        </span>
        {abierto ? (
          <ChevronUp className="size-4 shrink-0" />
        ) : (
          <ChevronDown className="size-4 shrink-0" />
        )}
      </button>

      {abierto && (
        <div className="mt-2 rounded-xl border border-border/80 bg-muted/20 p-3.5 sm:p-4 space-y-3.5 animate-in fade-in duration-150">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Graba una frase o párrafo breve en{" "}
            <strong className="text-foreground">
              {langConfig.name.toLowerCase()}
            </strong>{" "}
            aplicando{" "}
            <strong className="text-foreground">{flashcard.frente}</strong>. Si
            te trabas con alguna palabra, puedes decirla en español y te daré su
            equivalente natural.
          </p>

          {/* Controles de grabación / reproducción / evaluación */}
          {!resultado && (
            <div className="flex flex-wrap items-center gap-2">
              {!isRecording && !audioBlob && (
                <Button
                  type="button"
                  size="sm"
                  onClick={iniciarGrabacion}
                  className="gap-2"
                >
                  <Mic className="size-3.5" />
                  Grabar frase
                </Button>
              )}

              {isRecording && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={togglePausarGrabacion}
                    className="gap-1.5"
                  >
                    {isPaused ? (
                      <>
                        <Play className="size-3.5 fill-current" />
                        Reanudar
                      </>
                    ) : (
                      <>
                        <Pause className="size-3.5" />
                        Pausar
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={detenerGrabacion}
                    className="gap-2"
                  >
                    <Square className="size-3 fill-current" />
                    Detener ({formatearSegundos(recordingSeconds)})
                  </Button>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-xs font-medium",
                      isPaused
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-rose-600 dark:text-rose-400",
                    )}
                  >
                    <span
                      className={cn(
                        "size-2 rounded-full",
                        isPaused
                          ? "bg-amber-500"
                          : "bg-rose-500 animate-pulse",
                      )}
                    />
                    {isPaused ? "En pausa" : "Grabando..."}
                  </span>
                </>
              )}

              {!isRecording && audioBlob && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={togglePlayUser}
                    disabled={evaluando}
                    className="gap-1.5"
                  >
                    {isPlayingUser ? (
                      <Pause className="size-3.5" />
                    ) : (
                      <Play className="size-3.5" />
                    )}
                    <span>
                      {isPlayingUser ? "Pausar" : "Escuchar"} (
                      {formatearSegundos(recordingSeconds)})
                    </span>
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={iniciarGrabacion}
                    disabled={evaluando}
                    className="gap-1.5"
                  >
                    <RotateCcw className="size-3.5" />
                    Regrabar
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    onClick={evaluarGrabacion}
                    disabled={evaluando}
                    className="gap-1.5 ml-auto"
                  >
                    {evaluando ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        Evaluando...
                      </>
                    ) : (
                      <>
                        <Sparkles className="size-3.5" />
                        Evaluar con IA
                      </>
                    )}
                  </Button>
                </>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errorMsg}
            </div>
          )}

          {/* Resultado de evaluación contextualizada */}
          {resultado && (
            <div className="space-y-3 pt-1 animate-in fade-in duration-200">
              {(() => {
                const badge = estadoUsoBadge(resultado.uso_termino.estado_uso);
                const BadgeIcon = badge.Icon;
                const scoreCls =
                  resultado.score >= 80
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                    : resultado.score >= 60
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                      : "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30";
                return (
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border",
                        badge.cls,
                      )}
                    >
                      <BadgeIcon className="size-3.5" />
                      {badge.label}
                    </span>
                    <span
                      className={cn(
                        "text-xs font-bold px-2.5 py-1 rounded-full border tabular-nums",
                        scoreCls,
                      )}
                    >
                      Puntaje: {resultado.score}/100
                    </span>
                  </div>
                );
              })()}

              {/* Transcripción literal */}
              <div className="rounded-lg bg-background/80 border border-border/70 p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Lo que dijiste
                  </span>
                  {audioUrl && (
                    <button
                      type="button"
                      onClick={togglePlayUser}
                      className="text-[11px] font-medium text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      {isPlayingUser ? (
                        <Pause className="size-3" />
                      ) : (
                        <Play className="size-3" />
                      )}
                      {isPlayingUser ? "Pausar" : "Oír mi voz"}
                    </button>
                  )}
                </div>
                <p className="text-sm font-serif italic text-foreground">
                  "{resultado.transcription}"
                </p>
              </div>

              {/* Uso del término de la carta */}
              <div className="text-xs sm:text-sm text-foreground/90 leading-relaxed">
                <span className="font-semibold text-foreground">
                  Uso de "{flashcard.frente}":{" "}
                </span>
                {resultado.uso_termino.comentario}
              </div>

              {/* Versión nativa con botón de audio y selección + Anki */}
              {resultado.version_nativa && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                      ✨ Así lo diría un nativo
                    </span>
                    <div className="flex items-center gap-1.5">
                      {generandoCartaAnki && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-primary font-medium">
                          <Loader2 className="size-3 animate-spin" />
                          Creando carta...
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          reproducirAudioFlashcard(
                            undefined,
                            resultado.version_nativa,
                            langConfig.locale,
                          )
                        }
                        className="inline-flex items-center justify-center size-7 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                        title="Escuchar versión nativa"
                        aria-label="Escuchar versión nativa"
                      >
                        <Volume2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  <p
                    className="kindle-selectable text-sm font-serif font-medium text-foreground select-text leading-relaxed"
                    data-en={resultado.version_nativa}
                    data-es=""
                    dangerouslySetInnerHTML={{
                      __html: `"${resaltarPalabrasNativas(resultado.version_nativa)}"`,
                    }}
                  />
                  <p className="text-[11px] text-muted-foreground/80 italic">
                    💡 Selecciona cualquier palabra o expresión para crear su
                    carta con + Anki.
                  </p>
                </div>
              )}

              {/* Puentes Léxicos (palabras dichas en español) */}
              {resultado.puentes_lexicos &&
                resultado.puentes_lexicos.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 block">
                      🌉 Puentes léxicos (lo que dijiste en español)
                    </span>
                    {resultado.puentes_lexicos.map((pl, idx) => {
                      const ankiKey = `bridge:${pl.dicho_espanol}:${pl.equivalente_ingles}`;
                      const isAdded = itemsAgregados.has(ankiKey);

                      return (
                        <div
                          key={idx}
                          className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-2.5 text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="text-muted-foreground italic">
                                "{pl.dicho_espanol}"
                              </span>
                              <span className="text-muted-foreground">→</span>
                              <span className="font-semibold text-foreground">
                                {pl.equivalente_ingles}
                              </span>
                              {pl.ipa && (
                                <span className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
                                  /{pl.ipa.replace(/^\/|\/$/g, "")}/
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                reproducirAudioFlashcard(
                                  undefined,
                                  pl.equivalente_ingles,
                                  langConfig.locale,
                                )
                              }
                              className="inline-flex items-center justify-center size-6 shrink-0 rounded-full bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 transition-colors cursor-pointer"
                              title="Escuchar equivalente"
                              aria-label="Escuchar equivalente"
                            >
                              <Volume2 className="size-3" />
                            </button>
                          </div>
                          {pl.ejemplo && (
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-serif italic text-foreground/90 flex-1 min-w-0">
                                "{pl.ejemplo}"
                                {pl.ejemplo_espanol ? (
                                  <span className="not-italic font-sans text-muted-foreground">
                                    {" "}
                                    — {pl.ejemplo_espanol}
                                  </span>
                                ) : null}
                              </p>
                              <button
                                type="button"
                                onClick={() =>
                                  reproducirAudioFlashcard(
                                    undefined,
                                    pl.ejemplo,
                                    langConfig.locale,
                                  )
                                }
                                className="inline-flex items-center justify-center size-5 shrink-0 rounded-full text-muted-foreground hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                                title="Escuchar ejemplo"
                                aria-label="Escuchar ejemplo"
                              >
                                <Volume2 className="size-3" />
                              </button>
                            </div>
                          )}
                          <p className="text-muted-foreground">
                            {pl.explicacion}
                          </p>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-indigo-500/20">
                            {isAdded ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                                <Check className="size-3.5" />
                                Ya añadido
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">
                                Aprende esta palabra
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => abrirAnkiDesdePuente(pl, ankiKey)}
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer",
                                isAdded
                                  ? "border border-border bg-muted/50 text-muted-foreground hover:text-foreground hover:bg-muted"
                                  : "border border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20",
                              )}
                            >
                              <Brain className="size-3.5" />
                              {isAdded ? "Añadir de nuevo" : "Añadir a Anki"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

              {/* Correcciones gramaticales */}
              {resultado.correcciones_gramatica &&
                resultado.correcciones_gramatica.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                      Correcciones
                    </span>
                    {resultado.correcciones_gramatica.map((c, idx) => {
                      const ankiKey = `grammar:${c.original}:${c.correccion}`;
                      const isAdded = itemsAgregados.has(ankiKey);

                      return (
                        <div
                          key={idx}
                          className="rounded-lg bg-background/70 border border-border/60 p-2.5 text-xs space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="line-through text-rose-600 dark:text-rose-400">
                                {c.original}
                              </span>
                              <span className="text-muted-foreground">→</span>
                              <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                                {c.correccion}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                reproducirAudioFlashcard(
                                  undefined,
                                  c.correccion,
                                  langConfig.locale,
                                )
                              }
                              className="inline-flex items-center justify-center size-6 shrink-0 rounded-full bg-muted hover:bg-muted/80 text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                              title="Escuchar forma correcta"
                              aria-label="Escuchar forma correcta"
                            >
                              <Volume2 className="size-3" />
                            </button>
                          </div>
                          <p className="text-muted-foreground">
                            {c.explicacion}
                          </p>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50">
                            {isAdded ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                                <Check className="size-3.5" />
                                Ya añadido
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">
                                Refuerza esta corrección
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                abrirAnkiDesdeCorreccion(c, ankiKey)
                              }
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer",
                                isAdded
                                  ? "border border-border bg-muted/50 text-muted-foreground hover:text-foreground hover:bg-muted"
                                  : "border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20",
                              )}
                            >
                              <Brain className="size-3.5" />
                              {isAdded ? "Añadir de nuevo" : "Añadir a Anki"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

              {/* Pronunciación */}
              <div className="rounded-lg bg-background/60 border border-border/60 p-2.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Pronunciación
                  </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {resultado.pronunciacion_score}/100
                  </span>
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  {resultado.pronunciacion_feedback}
                </p>
                {resultado.palabras_a_mejorar &&
                  resultado.palabras_a_mejorar.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {resultado.palabras_a_mejorar.map((p, idx) => (
                        <div
                          key={idx}
                          className="rounded-md bg-muted/50 px-2 py-1.5 flex flex-col gap-0.5"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground">
                              {p.palabra}
                            </span>
                            {p.ipa && (
                              <span className="font-mono text-[11px] text-primary">
                                {p.ipa}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-muted-foreground">
                            {p.consejo}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
              </div>

              {/* Consejo rápido */}
              {resultado.tip_coach && (
                <div className="text-xs border-l-2 border-primary/60 bg-primary/5 px-3 py-2 rounded-r-lg text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    💡 Consejo:{" "}
                  </span>
                  {resultado.tip_coach}
                </div>
              )}

              <div className="pt-1 flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={reiniciarIntento}
                  className="gap-1.5 text-xs"
                >
                  <RotateCcw className="size-3.5" />
                  Intentar otra frase
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {resultado?.version_nativa && (
        <KindleSelection onRequestAnki={abrirAnkiDesdeSeleccion} />
      )}

      {ankiModalOpen && (
        <ModalAnki
          isOpen={ankiModalOpen}
          onClose={() => {
            setAnkiModalOpen(false);
            setPendingItemKey(null);
          }}
          cartasIniciales={cartasPropuestas}
          chatId={0}
          origen="speaking"
          onSuccess={(cartasGuardadas) => {
            if (pendingItemKey) {
              setItemsAgregados((prev) => {
                const next = new Set(prev);
                next.add(pendingItemKey);
                return next;
              });
              setPendingItemKey(null);
            }
            const nuevas = cartasGuardadas
              .map((c) => (c.palabra_clave || c.frente || "").trim())
              .filter(Boolean);
            if (nuevas.length > 0) {
              setPalabrasAgregadas((prev) =>
                Array.from(new Set([...prev, ...nuevas])),
              );
            }
          }}
        />
      )}
    </div>
  );
}
