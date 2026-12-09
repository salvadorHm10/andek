// عندك — Andek · Service Worker (PWA)
// Strategies: app-shell cache-first · catalog stale-while-revalidate
// · API network-first with offline fallback · push notifications.
const VERSION = "andek-v1.0.0";
const SHELL = `${VERSION}-shell`;
const RUNTIME = `${VERSION}-runtime`;
const SHELL_ASSETS = ["./", "./index.html", "./manifest.webmanifest",
  "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;                       // الكتابات لا تُخزّن أبداً
  if (url.pathname.includes("/rest/v1/") || url.pathname.includes("/functions/v1/")) {
    e.respondWith(fetch(e.request).catch(() =>
      new Response(JSON.stringify({ error: "offline" }), { headers: { "Content-Type": "application/json" }, status: 503 })));
    return;
  }
  if (e.request.mode === "navigate") {                          // الصفحات: شبكة أولاً
    e.respondWith(fetch(e.request).then((r) => {
      const copy = r.clone(); caches.open(SHELL).then((c) => c.put("./index.html", copy));
      return r;
    }).catch(() => caches.match("./index.html")));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => {        // الأصول: SWR
    const net = fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(RUNTIME).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => hit);
    return hit || net;
  }));
});
self.addEventListener("message", (e) => {
  if (e.data?.type === "PRECACHE" && Array.isArray(e.data.urls))
    caches.open(RUNTIME).then((c) => c.addAll(e.data.urls.slice(0, 60)));
});
self.addEventListener("push", (e) => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(d.title || "عندك — Andek", {
    body: d.body || "", icon: "./icons/icon-192.png", badge: "./icons/icon-192.png",
    dir: "rtl", lang: "ar", data: { url: d.url || "./" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow(e.notification.data?.url || "./"));
});
