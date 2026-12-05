// premium-analysis-info-ux-v03651-business-ranking-p3 + premium-business-account-segment-v03671 + premium-business-billing-p5 + premium-direct-compare-p6 + premium-direct-tab-p7 + premium-camera-direct-v03632 + premium-compare-ready-v03633 + premium-calculator-entry-v03634 + premium-offer-controls-v03635 + premium-camera-compact-v03636 + premium-profile-responsive-v03637
const CACHE = "offertalogica-premium-v03643-home-spend-status-yellow";
const APP_SHELL = [
  "/app.html",
  "/app-dialog.js",
  "/app-install.js",
  "/app-auth.js",
  "/app-support.js",
  "/app-utilities.js",
  "/app-premium-bills.js",
  "/manifest.webmanifest",
  "/assets/logo-offertalogica-header.png",
  "/assets/logo-offertalogica-icon.png",
  "/assets/logo-switcho.png",
  "/assets/app-icon-180.png",
  "/assets/app-icon-192.png",
  "/assets/app-icon-512.png",
  "/assets/app-icon-1024.png",
  "/come-funziona.html",
  "/termini-condizioni.html",
  "/privacy-premium.html",
  "/offerte-luce-gas-aggiornate.html",
  "/premium-ai-validation.js",
  "/data/protezione-ol-caller-id.json"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE).then(cache =>
      // addAll fails the whole install if a single URL 404s; add one by one
      // so a missing/renamed page doesn't break the entire app shell cache.
      Promise.all(
        APP_SHELL.map(url =>
          cache.add(new Request(url, { cache: "reload" })).catch(err => console.warn("Precache saltato:", url, err))
        )
      )
    )
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

async function cachePut(request, response) {
  try {
    const cache = await caches.open(CACHE);
    await cache.put(request, response);
  } catch (err) {
    console.warn("Impossibile aggiornare la cache:", request.url, err);
  }
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const liveMainPaths = new Set([
    "/",
    "/data/calcolo-parametri.json",
    "/data/offerte-proposte.json",
    "/data/offerte-arera-menu.json",
    "/data/provider-brand.json",
    "/assets/ol-app-access.css",
    "/come-funziona.html",
    "/come-leggere-bolletta-luce-gas.html",
    "/offerte-luce-gas-aggiornate.html",
    "/partner.html",
    "/casa-smart.html",
    "/internet-casa.html"
  ]);
  const premiumSecurityLivePath =
    url.pathname === "/app.html"
    || ["/app-auth.js", "/app-support.js", "/app-utilities.js", "/app-premium-bills.js", "/premium-ai-validation.js"].includes(url.pathname)
    || url.pathname.startsWith("/staff")
    || url.pathname === "/data/protezione-ol-caller-id.json";

  if (premiumSecurityLivePath || liveMainPaths.has(url.pathname) || url.pathname.startsWith("/fornitori/")) {
    event.respondWith(fetch(request, { cache: "no-store" }));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) cachePut(request, response.clone());
          return response;
        })
        .catch(async () => (await caches.match(request)) || caches.match("/app.html"))
    );
    return;
  }

  if (["style", "script", "image", "font"].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then(cached => {
        const network = fetch(request).then(response => {
          if (response.ok) cachePut(request, response.clone());
          return response;
        }).catch(() => cached);
        return cached || network;
      })
    );
  }
});
