'use strict';
/* 入口页 Service Worker：只为让入口可添加到桌面（PWA 安装条件），
   并在没网时给出入口外壳。导航永远 network-first，绝不让旧入口
   缓存挡住新版跳转逻辑；不缓存任何机器站内页面/API。 */
const CACHE = 'yunhai-entrance-v2';
const SHELL = [
  './',
  './index.html',
  './manifest-home.webmanifest',
  './manifest-home-cn.webmanifest',
  './manifest-atlas.webmanifest',
  './manifest-atlas-cn.webmanifest',
  './icon.svg',
  './icon-cn.svg',
  './icon-global.svg',
];
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 机器探活/跳转不拦截
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('./index.html', { ignoreSearch: true }))
    );
    return;
  }
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req))
  );
});
