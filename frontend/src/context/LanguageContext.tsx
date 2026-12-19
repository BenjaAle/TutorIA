import {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";

export type SupportedLanguage = "en" | "pt";

export interface LanguageConfig {
  code: SupportedLanguage;
  name: string;
  nativeName: string;
  flag: string;
  label: string;
  locale: string;
  deckName: string;
  tutorTitle: string;
  tagline: string;
}

export const LANGUAGES_CONFIG: Record<SupportedLanguage, LanguageConfig> = {
  en: {
    code: "en",
    name: "Inglés",
    nativeName: "English",
    flag: "🇬🇧",
    label: "EN",
    locale: "en-US",
    deckName: "Ingles_IA",
    tutorTitle: "Tutor de Inglés",
    tagline: "Aprende y practica inglés natural con inteligencia artificial",
  },
  pt: {
    code: "pt",
    name: "Português",
    nativeName: "Português do Brasil",
    flag: "🇧🇷",
    label: "PT",
    locale: "pt-BR",
    deckName: "Portugues_IA",
    tutorTitle: "Tutor de Português",
    tagline: "Aprenda e pratique português do Brasil natural com IA",
  },
};

const STORAGE_KEY = "app_learning_language";

interface LanguageContextType {
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  langConfig: LanguageConfig;
}

const LanguageContext = createContext<LanguageContextType | undefined>(
  undefined,
);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<SupportedLanguage>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "pt" || saved === "en") {
      return saved;
    }
    return "en";
  });

  const setLanguage = (newLang: SupportedLanguage) => {
    setLanguageState(newLang);
    localStorage.setItem(STORAGE_KEY, newLang);
    // Disparar evento para que componentes oyentes recarguen si es necesario
    window.dispatchEvent(
      new CustomEvent("learning-language-changed", { detail: newLang }),
    );
  };

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, language);
  }, [language]);

  const langConfig = LANGUAGES_CONFIG[language];

  return (
    <LanguageContext.Provider value={{ language, setLanguage, langConfig }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage debe usarse dentro de un LanguageProvider");
  }
  return context;
}
