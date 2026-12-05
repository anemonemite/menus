// ---------- service worker : l'appli s'ouvre même sans réseau ----------
// Repris du Carnet Forme. Les fichiers du site sont gardés en cache, stratégie « cache d'abord,
// mise à jour en arrière-plan » : l'appli démarre tout de suite, et une nouvelle version mise en ligne
// s'affiche à l'ouverture suivante. Après une grosse modification, changer VERSION force le renouvellement du cache.
// (La sélection, la liste de courses et les fiches sont gardées à part, dans le localStorage du téléphone.)
const VERSION = "menus-v14";
// photos des recettes : cache à part, gardé d'une version à l'autre (chaque photo a une adresse unique)
const PHOTOS = "menus-photos";
const FILES = [
  "./", "manifest.webmanifest", "css/style.css",
  "js/app.js", "js/auth.js", "js/config.js", "js/courses.js", "js/envois.js", "js/fichier.js", "js/liste.js", "js/store.js", "js/vendor/supabase.js",
  "data/recettes-depart.json",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png"
];

self.addEventListener("install", e => {
  // cache: "reload" : on va chercher les fichiers sur le serveur, pas dans le cache du navigateur
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== PHOTOS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  // photo d'une recette (Stockage Supabase) : servie depuis le cache si on l'a déjà, visible hors ligne
  if (url.pathname.includes("/storage/v1/object/public/photos/")) {
    e.respondWith(caches.open(PHOTOS).then(async cache => {
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    }));
    return;
  }
  // polices Google : gardées en cache pour l'affichage hors ligne
  const isFont = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  // tout le reste hors du site (Supabase notamment) passe directement par le réseau
  if (url.origin !== location.origin && !isFont) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    // toute ouverture de page (y compris un lien de connexion avec ?… ou #…) sert la page d'accueil
    const key = req.mode === "navigate" ? "./" : req;
    const cached = await cache.match(key, { ignoreSearch: req.mode === "navigate" });
    const fresh = fetch(req, isFont ? {} : { cache: "no-cache" }).then(res => {
      if (res.ok && !res.redirected) cache.put(key, res.clone());
      return res;
    }).catch(() => cached);
    if (cached) { e.waitUntil(fresh); return cached; }
    return fresh;
  }));
});
