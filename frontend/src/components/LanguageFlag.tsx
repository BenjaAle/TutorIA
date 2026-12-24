import { type SupportedLanguage } from "../context/LanguageContext";
import { cn } from "@/lib/utils";

interface LanguageFlagProps {
  lang: SupportedLanguage;
  className?: string;
}

export default function LanguageFlag({ lang, className }: LanguageFlagProps) {
  if (lang === "pt") {
    return (
      <svg
        viewBox="0 0 28 20"
        className={cn(
          "inline-block w-5 h-3.5 shrink-0 rounded-[3px] ring-1 ring-black/10 dark:ring-white/15",
          className,
        )}
        role="img"
        aria-label="Bandera de Brasil"
      >
        <rect width="28" height="20" fill="#009B3A" />
        <polygon points="14,2.2 25.2,10 14,17.8 2.8,10" fill="#FFDF00" />
        <circle cx="14" cy="10" r="4.5" fill="#002776" />
        <path
          d="M9.9 9.1 C12.4 8.2 15.8 8.7 18.2 10.6"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.05"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 28 20"
      className={cn(
        "inline-block w-5 h-3.5 shrink-0 rounded-[3px] ring-1 ring-black/10 dark:ring-white/15",
        className,
      )}
      role="img"
      aria-label="Bandera de Estados Unidos"
    >
      <rect width="28" height="20" fill="#FFFFFF" />
      <g fill="#B22234">
        <rect y="0" width="28" height="1.54" />
        <rect y="3.08" width="28" height="1.54" />
        <rect y="6.15" width="28" height="1.54" />
        <rect y="9.23" width="28" height="1.54" />
        <rect y="12.31" width="28" height="1.54" />
        <rect y="15.38" width="28" height="1.54" />
        <rect y="18.46" width="28" height="1.54" />
      </g>
      <rect width="12" height="10.77" fill="#3C3B6E" />
      <g fill="#FFFFFF">
        <circle cx="2" cy="2.1" r="0.6" />
        <circle cx="4.5" cy="2.1" r="0.6" />
        <circle cx="7" cy="2.1" r="0.6" />
        <circle cx="9.5" cy="2.1" r="0.6" />
        <circle cx="3.25" cy="3.9" r="0.6" />
        <circle cx="5.75" cy="3.9" r="0.6" />
        <circle cx="8.25" cy="3.9" r="0.6" />
        <circle cx="2" cy="5.7" r="0.6" />
        <circle cx="4.5" cy="5.7" r="0.6" />
        <circle cx="7" cy="5.7" r="0.6" />
        <circle cx="9.5" cy="5.7" r="0.6" />
        <circle cx="3.25" cy="7.5" r="0.6" />
        <circle cx="5.75" cy="7.5" r="0.6" />
        <circle cx="8.25" cy="7.5" r="0.6" />
        <circle cx="2" cy="9.2" r="0.6" />
        <circle cx="4.5" cy="9.2" r="0.6" />
        <circle cx="7" cy="9.2" r="0.6" />
        <circle cx="9.5" cy="9.2" r="0.6" />
      </g>
    </svg>
  );
}
