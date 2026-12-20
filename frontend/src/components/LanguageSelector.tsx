import { useLanguage, type SupportedLanguage } from "../context/LanguageContext";
import { cn } from "@/lib/utils";

interface LanguageSelectorProps {
  className?: string;
  onLanguageChange?: (lang: SupportedLanguage) => void;
}

export default function LanguageSelector({
  className,
  onLanguageChange,
}: LanguageSelectorProps) {
  const { language, setLanguage } = useLanguage();

  const handleSelect = (lang: SupportedLanguage) => {
    if (lang === language) return;
    setLanguage(lang);
    if (onLanguageChange) {
      onLanguageChange(lang);
    }
  };

  return (
    <div
      className={cn(
        "flex items-center rounded-xl bg-muted/60 p-1 border border-border/60 shadow-2xs",
        className,
      )}
      role="group"
      aria-label="Seleccionar idioma de aprendizaje"
    >
      <button
        type="button"
        onClick={() => handleSelect("en")}
        className={cn(
          "flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium transition-all duration-200 select-none",
          language === "en"
            ? "bg-card text-foreground font-semibold shadow-xs border border-border/80"
            : "text-muted-foreground hover:text-foreground hover:bg-muted/40",
        )}
        title="Aprender Inglés"
      >
        <span className="text-sm leading-none" role="img" aria-label="Bandera de Reino Unido">
          🇬🇧
        </span>
        <span>Inglés</span>
      </button>

      <button
        type="button"
        onClick={() => handleSelect("pt")}
        className={cn(
          "flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium transition-all duration-200 select-none",
          language === "pt"
            ? "bg-card text-foreground font-semibold shadow-xs border border-border/80"
            : "text-muted-foreground hover:text-foreground hover:bg-muted/40",
        )}
        title="Aprender Português do Brasil"
      >
        <span className="text-sm leading-none" role="img" aria-label="Bandera de Brasil">
          🇧🇷
        </span>
        <span>Português</span>
      </button>
    </div>
  );
}
