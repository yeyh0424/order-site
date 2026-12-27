/* 老葉牛肉麵 PWA Service Worker — 僅外殼快取；/api/ 一律直通（菜單價格/看板/庫存須即時） */
'use strict';
const CACHE = 'order-shell-v2.0.0';
const SHELL = ['/', '/favicon.svg', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  if (u.pathname.startsWith('/api/')) return; /* 直通，不快取任何 API */
  if (e.request.mode === 'navigate') {
    /* 导航网络优先；离线回退快取外壳（页面自带离线模式横幅） */
    e.respondWith(
      fetch(e.request).then(r => {
        if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put('/', cp)); }
        return r;
      }).catch(() => caches.match('/'))
    );
    return;
  }
  if (SHELL.includes(u.pathname)) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)));
  }
});