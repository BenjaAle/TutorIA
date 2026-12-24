// Service Worker ligero para habilitar instalación PWA / WebAPK en Android e iOS
// sin interferir con Firebase Auth, Render API, Cloudinary ni AnkiConnect.
const CACHE_NAME = "tutoria-pwa-v1";
const STATIC_PRECACHE = [
  "/manifest.json",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_PRECACHE))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Ignorar cualquier petición externa (Render, Firebase, Cloudinary, Pexels, AnkiConnect)
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/__/")) return;

  // Navegación HTML: siempre intentar red primero para mantener la app actualizada
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            "<!doctype html><html lang='es'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>TutorIA - Sin conexión</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;text-align:center;padding:24px}button{margin-top:16px;padding:10px 20px;border-radius:10px;border:none;background:#2563eb;color:#fff;font-weight:600;font-size:15px;cursor:pointer}</style></head><body><div><h2>Sin conexión a Internet</h2><p>TutorIA necesita conexión para hablar con la IA y cargar tu progreso.</p><button onclick='location.reload()'>Reintentar</button></div></body></html>",
            {
              status: 200,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            },
          ),
      ),
    );
    return;
  }

  // Íconos y manifest precacheados: cache-first con fallback a red
  if (STATIC_PRECACHE.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request)),
    );
  }
});
