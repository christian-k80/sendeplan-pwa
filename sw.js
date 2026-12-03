// Offline-Cache. Bei jeder Änderung an der App die Version hochzählen.
const CACHE_PREFIX = "sendeplan-";
const CACHE = CACHE_PREFIX + "v9";
const ASSETS = [
    "./", "index.html", "style.css", "manifest.webmanifest",
    "js/app.js", "js/scheduler.js", "js/zip.js", "js/mp3.js", "js/history.js",
    "icons/icon-192.png", "icons/icon-512.png"
];

self.addEventListener("install", event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: "reload" })))));
});

self.addEventListener("message", event => {
    if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", event => {
    // Nur eigene alte Caches löschen (gleiche Domain wie andere Apps möglich).
    event.waitUntil(caches.keys().then(keys => Promise.all(
        keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
            .map(key => caches.delete(key))
    )));
});

self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;
    event.respondWith(
        caches.open(CACHE)
            .then(cache => cache.match(event.request))
            .then(hit => hit || fetch(event.request))
    );
});
