const rawApiUrl = (import.meta.env.VITE_API_URL || "").trim().replace(/\/+$/, "");

/**
 * URL base del backend en producción (ej. "https://tutoria-api.onrender.com").
 * En desarrollo local con Vite proxy queda vacía ("") para usar rutas relativas.
 */
export const API_BASE_URL = rawApiUrl;

/**
 * Resuelve rutas de archivos estáticos o endpoints del backend:
 * - Si ya es una URL remota (ej. Cloudinary https://...) o blob:/data:, la devuelve tal cual.
 * - Si empieza con "/" y existe VITE_API_URL, le antepone el dominio del backend.
 */
export function resolveBackendUrl(path: string | null | undefined): string {
  const clean = (path || "").trim();
  if (!clean) return "";
  if (
    clean.startsWith("http://") ||
    clean.startsWith("https://") ||
    clean.startsWith("blob:") ||
    clean.startsWith("data:")
  ) {
    return clean;
  }
  if (API_BASE_URL && clean.startsWith("/")) {
    return `${API_BASE_URL}${clean}`;
  }
  return clean;
}
