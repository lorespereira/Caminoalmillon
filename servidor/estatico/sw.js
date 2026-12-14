// Cache de respaldo, no de datos. Los datos viven en el servidor: acá solo
// se guarda el cascarón para que el app abra aunque no haya señal.
//
// Es "primero la red": siempre se pide al servidor y el cache es el plan B.
// Importa porque la página de inicio ahora depende de la sesión — si se
// sirviera del cache sin preguntar, podría mostrar el cascarón a alguien
// que ya cerró sesión.
const CACHE = "camino-v29";
const ARCHIVOS = ["/", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  // Los datos NUNCA se guardan en cache: si se guardaran, el app podría
  // mostrar finanzas viejas creyendo que son las de ahora.
  if (url.pathname.startsWith("/api/")) return;
  // Tampoco la pantalla de clave.
  if (url.pathname === "/entrar" || url.pathname === "/salir") return;

  e.respondWith(
    fetch(e.request)
      .then((r) => {
        const copia = r.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copia)).catch(() => {});
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("/")))
  );
});
