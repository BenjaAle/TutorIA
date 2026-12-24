import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"), //@ envia directo a src (en navegador)
    },
  },
  // Añadí server para poder hacer proxy al backend y evitar problemas de CORS
  // para no escribir la ruta completa en los fetch
  server: {
    allowedHosts: true,
    proxy: {
      // Todo lo que empiece por /api, /chats, etc. va al backend
      "/api": "http://127.0.0.1:8000",
      "/chats": {
        target: "http://127.0.0.1:8000",
        bypass: (req) => {
          if (req.headers.accept?.includes("text/html")) {
            return "/index.html";
          }
        },
      },
      "/chat": {
        target: "http://127.0.0.1:8000",
        bypass: (req) => {
          if (req.headers.accept?.includes("text/html")) {
            return "/index.html";
          }
        },
      },
      "/crear_chat": "http://127.0.0.1:8000",
      "/proponer_cartas": "http://127.0.0.1:8000",
      "/preparar_cartas_anki": "http://127.0.0.1:8000",
      "/confirmar_inyeccion_local": "http://127.0.0.1:8000",
      "/inyectar_cartas": "http://127.0.0.1:8000",
      "/exportar_apkg": "http://127.0.0.1:8000",
      "/generar_historia": "http://127.0.0.1:8000",
      "/proponer_carta_unica": "http://127.0.0.1:8000",
      "/ejercicios": "http://127.0.0.1:8000",
      // Los audios estáticos también se piden al backend
      "/static": "http://127.0.0.1:8000",
    },
  },
});
