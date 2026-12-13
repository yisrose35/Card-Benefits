// Network-first service worker: when you're online you always get the latest app and data;
// when you're offline you get the last copy that loaded. No reinstall is ever needed.
const CACHE = "card-benefits-v1";
const SHELL = ["./", "index.html", "styles.css", "app.js", "engine.js", "claude.js", "manifest.webmanifest",
  "data/cards.json", "data/playbooks.json", "data/changelog.json", "icons/icon.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // API calls and the OCR CDN go straight out
  e.respondWith((async () => {
    try {
      const fresh = await fetch(new Request(req, { cache: "no-cache" }));
      if (fresh.ok) { const c = await caches.open(CACHE); c.put(req, fresh.clone()); }
      return fresh;
    } catch {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === "navigate") { const idx = await caches.match("index.html"); if (idx) return idx; }
      return new Response("Offline", { status: 503 });
    }
  })());
});
