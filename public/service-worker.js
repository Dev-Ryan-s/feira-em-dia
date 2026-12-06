const CACHE_NAME = "feira-em-dia-v1";
const APP_SHELL = [
    "/",
    "/index.html",
    "/style.css",
    "/app.js",
    "/password-toggle.js",
    "/logo-feira-em-dia.png",
    "/favicon.png",
    "/icon-192.png",
    "/icon-512.png",
    "/manifest.webmanifest"
];

self.addEventListener("install", event => {
    event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
    self.skipWaiting();
});

self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys().then(keys => Promise.all(
            keys.filter(key => key.startsWith("feira-em-dia-") && key !== CACHE_NAME)
                .map(key => caches.delete(key))
        )).then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", event => {
    const requestUrl = new URL(event.request.url);
    if (event.request.method !== "GET" || requestUrl.origin !== self.location.origin ||
        requestUrl.pathname.startsWith("/api/") || requestUrl.pathname.endsWith(".apk") ||
        requestUrl.search) {
        return;
    }

    event.respondWith((async () => {
        try {
            const response = await fetch(event.request);
            if (response.ok && response.type === "basic") {
                const cache = await caches.open(CACHE_NAME);
                await cache.put(event.request, response.clone());
            }
            return response;
        } catch {
            const cached = await caches.match(event.request);
            if (cached) return cached;
            if (event.request.mode === "navigate") {
                const appShell = await caches.match("/index.html");
                if (appShell) return appShell;
            }
            return Response.error();
        }
    })());
});
