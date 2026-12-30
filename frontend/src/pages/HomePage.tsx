import { Link } from "react-router-dom";
import { MessageSquare, BookOpen, Speech, TextCursorInput, Mic, Layers } from "lucide-react";
//import { useLanguage } from "../context/LanguageContext";
// import LanguageFlag from "../components/LanguageFlag";

export default function HomePage() {
  //const { langConfig } = useLanguage();

  return (
    <main className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-6 py-10 md:grid md:grid-cols-[1fr_1.1fr] md:items-center md:gap-16 md:py-16">
        <section>
          {/*
          <div className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-muted/50 px-3.5 py-1 text-xs font-medium text-foreground mb-4 shadow-2xs">
            <LanguageFlag lang={langConfig.code} />
            <span>Aprendiendo {langConfig.name}</span>
          </div>
          */}
          <h1 className="mt-2 font-serif text-4xl font-semibold leading-[1.1] tracking-tight text-balance md:text-5xl text-foreground">
            Distintas modalidades de estudio
          </h1>
          <p className="mt-5 max-w-md leading-relaxed text-muted-foreground text-pretty">
            Conversa, escucha historias, entrena con ejercicios, practica tu speaking y
            pronunciación. Elige tu ritmo y la IA se encarga del resto.
          </p>
          <dl className="mt-10 grid max-w-sm grid-cols-3 gap-4 border-t border-border pt-6 text-sm">
            <div>
              <dt className="text-muted-foreground">Chats</dt>
              <dd className="mt-1 font-serif text-2xl text-foreground">
                Gemini
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Flashcards</dt>
              <dd className="mt-1 font-serif text-2xl text-foreground">FSRS</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Imágenes</dt>
              <dd className="mt-1 font-serif text-2xl text-foreground">
                Pexels
              </dd>
            </div>
          </dl>
        </section>

        <div className="flex flex-col gap-6">
          <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
            <h3 className="font-serif text-xl font-medium mb-4">
              ¿Con qué quieres aprender hoy?
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Link
                to="/speaking"
                className="group flex flex-col gap-2 rounded-xl border border-border p-4 transition-colors hover:border-primary/50 hover:bg-primary/5 sm:col-span-2"
              >
                <div className="flex items-center gap-2">
                  <Mic className="size-6 text-rose-500 group-hover:scale-110 transition-transform" />
                  <span className="font-medium">Práctica de Speaking</span>
                </div>
                <span className="text-xs text-muted-foreground">
                  Entrena fluidez, ritmo, pronunciación y vocabulario con retroalimentación de la IA.
                </span>
              </Link>
              <Link
                to="/chats"
                className="group flex flex-col gap-2 rounded-xl border border-border p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
              >
                <MessageSquare className="size-6 text-primary group-hover:scale-110 transition-transform" />
                <span className="font-medium">Ir a Chats</span>
                <span className="text-xs text-muted-foreground">
                  Conversaciones guiadas por IA para extraer vocabulario.
                </span>
              </Link>
              <Link
                to="/historias"
                className="group flex flex-col gap-2 rounded-xl border border-border p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
              >
                <BookOpen className="size-6 text-blue-500 group-hover:scale-110 transition-transform" />
                <span className="font-medium">Ir a Historias</span>
                <span className="text-xs text-muted-foreground">
                  Lee cuentos personalizados e incorpora palabras a tu mazo.
                </span>
              </Link>
              <Link
                to="/flashcards"
                className="group flex flex-col gap-2 rounded-xl border border-border p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
              >
                <Layers className="size-6 text-amber-500 group-hover:scale-110 transition-transform" />
                <span className="font-medium">Ir a Flashcards</span>
                <span className="text-xs text-muted-foreground">
                  Repasa tu vocabulario con repetición espaciada (FSRS) y modo escritura.
                </span>
              </Link>
              <Link
                to="/cloze"
                className="group flex flex-col gap-2 rounded-xl border border-border p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
              >
                <TextCursorInput className="size-6 text-purple-500 group-hover:scale-110 transition-transform" />
                <span className="font-medium">Ir a Cloze</span>
                <span className="text-xs text-muted-foreground">
                  Entrena tu memoria a largo plazo completando ejercicios.
                </span>
              </Link>
              <Link
                to="/fonetica"
                className="group flex flex-col gap-2 rounded-xl border border-border p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
              >
                <Speech className="size-6 text-emerald-500 group-hover:scale-110 transition-transform" />
                <span className="font-medium">Ir a Fonética</span>
                <span className="text-xs text-muted-foreground">
                  Mejora tu pronunciación de los 44 fonemas.
                </span>
              </Link>
            </div>
          </div>
        </div>
      </div>

    </main>
  );
}
