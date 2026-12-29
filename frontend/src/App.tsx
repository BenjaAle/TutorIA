// src/App.tsx
import { useEffect, useState } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
  useParams,
} from "react-router-dom";
import Sidebar from "./components/Sidebar.tsx";
import ChatPage from "./pages/ChatPage.tsx";
import HistoriasPage from "./pages/HistoriasPage.tsx";
import FoneticaPage from "./pages/FoneticaPage.tsx";
import ClozePage from "./pages/ClozePage.tsx";
import HomePage from "./pages/HomePage.tsx";
import SpeakingPage from "./pages/SpeakingPage.tsx";
import FlashcardsPage from "./pages/FlashcardsPage.tsx";
import { Loader2 } from "lucide-react";

// Variable que pasa al navegador y guarda el id del ultimo chat seleccionado
const CHAT_STORAGE_KEY = "selectedChatId";

// Esta funcion se encarga de sincronizar el id del chat con la URL
function ChatRouteSync({
  onSelectChat,
}: {
  onSelectChat: (chatId: number | null) => void;
}) {
  // creo directamente la interfaz de ChatRouteSync
  const navigate = useNavigate(); // Hook que permite navegar entre páginas
  const { chatId } = useParams(); // Hook que permite obtener los parámetros de la URL (lo guarda en chatId)

  useEffect(() => {
    const parsedChatId = Number(chatId);

    // Si no hay id del chat seleccionado, o si el id del chat seleccionado no es un número, navega a la página principal
    if (!chatId || Number.isNaN(parsedChatId)) {
      navigate("/chats", { replace: true }); // Navega a la página de chats
      return;
    }

    onSelectChat(parsedChatId); // Actualiza el estado del chat seleccionado
    // dispara setSelectedChatId(parsedChatId) accionando el useEffect de App.tsx (ie renderizando la pagina)
    navigate("/chats", { replace: true }); // Navega a la página de chats.
    // replace: true para que no pueda volver una pagina atras y caer en un bucle infinito de ir atras a adelante
  }, [chatId, navigate, onSelectChat]);

  return null; // Componente que no renderiza nada, solo sincroniza el estado del chat con la URL
}

import type { User } from "firebase/auth";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "./firebase";
import { Login } from "./components/Login";
import { LanguageProvider } from "./context/LanguageContext";
import { API_BASE_URL } from "./lib/api";

// Interceptar fetch GLOBAL para enviar token, resolver VITE_API_URL en producción y adjuntar idioma (SOLO a nuestro backend)
const originalFetch = window.fetch;
window.fetch = async (...args) => {
  const [url, config] = args;

  // Solo inyectar si la request va hacia nuestro backend (rutas relativas, backend local o VITE_API_URL)
  // Ignorar requests a otros dominios (ej. Firebase identitytoolkit, gstatic, pexels, cloudinary)
  const urlString =
    typeof url === "string" ? url : url instanceof Request ? url.url : "";
  const isAnkiConnectRequest =
    urlString.startsWith("http://127.0.0.1:8765") ||
    urlString.startsWith("http://localhost:8765");
  const isBackendRequest =
    !isAnkiConnectRequest &&
    (urlString.startsWith("/") ||
      urlString.startsWith("http://127.0.0.1") ||
      urlString.startsWith("http://localhost") ||
      (Boolean(API_BASE_URL) && urlString.startsWith(API_BASE_URL)));

  if (isBackendRequest) {
    const token = await auth.currentUser?.getIdToken();
    const currentLang = localStorage.getItem("app_learning_language") || "en";

    // Normalizar Headers a objeto plano limpio
    const plainHeaders: Record<string, string> = {};
    if (config?.headers) {
      if (config.headers instanceof Headers) {
        config.headers.forEach((val, key) => {
          plainHeaders[key] = val;
        });
      } else if (Array.isArray(config.headers)) {
        config.headers.forEach(([key, val]) => {
          plainHeaders[key] = val;
        });
      } else {
        Object.assign(plainHeaders, config.headers);
      }
    }

    if (token) {
      plainHeaders["Authorization"] = `Bearer ${token}`;
    }
    plainHeaders["X-Learning-Language"] = currentLang;

    // Resolver prefijo VITE_API_URL en producción si la ruta es relativa
    let finalUrl = urlString;
    if (typeof url === "string" && finalUrl.startsWith("/") && API_BASE_URL) {
      finalUrl = `${API_BASE_URL}${finalUrl}`;
    }

    // Inyectar también ?idioma= en la URL si no está presente
    if (typeof url === "string" && !finalUrl.includes("idioma=")) {
      const sep = finalUrl.includes("?") ? "&" : "?";
      finalUrl = `${finalUrl}${sep}idioma=${currentLang}`;
    }

    const newConfig: RequestInit = {
      ...(config || {}),
      headers: plainHeaders,
    };

    return originalFetch.call(window, finalUrl, newConfig);
  }
  return originalFetch(...args);
};

function MainLayout({
  selectedChatId,
  onSelectChat,
  children,
}: {
  selectedChatId: number | null;
  onSelectChat: (chatId: number | null) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background font-sans">
      <Sidebar selectedChatId={selectedChatId} onSelectChat={onSelectChat} />

      <main className="flex-1 overflow-y-auto relative flex flex-col">
        {children}
      </main>
    </div>
  );
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Authentication observer
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const [selectedChatId, setSelectedChatId] = useState<number | null>(() => {
    const storedChatId = window.localStorage.getItem(CHAT_STORAGE_KEY);
    if (!storedChatId) return null;
    const parsedChatId = Number(storedChatId);
    return Number.isNaN(parsedChatId) ? null : parsedChatId;
  });

  useEffect(() => {
    if (selectedChatId === null) {
      window.localStorage.removeItem(CHAT_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(CHAT_STORAGE_KEY, String(selectedChatId));
  }, [selectedChatId]);

  // Limpiar el chat activo únicamente cuando el usuario cambia de idioma
  useEffect(() => {
    const handleLanguageChange = () => {
      setSelectedChatId(null);
    };
    window.addEventListener("learning-language-changed", handleLanguageChange);
    return () =>
      window.removeEventListener(
        "learning-language-changed",
        handleLanguageChange,
      );
  }, []);

  if (loading) {
    return (
      <div className="flex h-dvh w-full flex-col items-center justify-center bg-background text-muted-foreground gap-3 font-sans">
        <Loader2 className="size-8 animate-spin text-primary" />
        <h2 className="text-sm font-medium">Cargando sesión...</h2>
      </div>
    );
  }

  // Auth Guard
  if (!user) {
    return <Login />;
  }

  return (
    <LanguageProvider>
      <BrowserRouter>
        <Routes>
          <Route
            path="/"
            element={
              <MainLayout
                selectedChatId={selectedChatId}
                onSelectChat={setSelectedChatId}
              >
                <HomePage />
              </MainLayout>
            }
          />
          <Route
            path="/chats"
            element={
              <MainLayout
                selectedChatId={selectedChatId}
                onSelectChat={setSelectedChatId}
              >
                {/*Renderiza el chat guardado en el localStorage*/}
                <ChatPage selectedChatId={selectedChatId} />
              </MainLayout>
            }
          />
          <Route
            path="/chat/:chatId"
            element={<ChatRouteSync onSelectChat={setSelectedChatId} />}
          />

          <Route path="/historias" element={<HistoriasPage />} />

          <Route
            path="/fonetica"
            element={
              <MainLayout
                selectedChatId={selectedChatId}
                onSelectChat={setSelectedChatId}
              >
                <FoneticaPage />
              </MainLayout>
            }
          />
          <Route
            path="/flashcards"
            element={
              <MainLayout
                selectedChatId={selectedChatId}
                onSelectChat={setSelectedChatId}
              >
                <FlashcardsPage />
              </MainLayout>
            }
          />
          <Route
            path="/cloze"
            element={
              <MainLayout
                selectedChatId={selectedChatId}
                onSelectChat={setSelectedChatId}
              >
                <ClozePage />
              </MainLayout>
            }
          />
          <Route
            path="/speaking"
            element={
              <MainLayout
                selectedChatId={selectedChatId}
                onSelectChat={setSelectedChatId}
              >
                <SpeakingPage />
              </MainLayout>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </LanguageProvider>
  );
}

export default App;
