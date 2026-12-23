'use strict';
/* 入口页 Service Worker：只为让入口可添加到桌面（PWA 安装条件），
   并在没网时给出入口外壳。导航与外壳文件永远 network-first 且
   cache:'no-store' 绕过 GitHub Pages 的 HTTP 缓存（max-age=600），
   绝不让旧入口挡住新版（曾出现首访旧版上下布局、刷新才变新版）；
   不缓存任何机器站内页面/API。 */
const CACHE = 'yunhai-entrance-v7';
const SHELL = [
  './',
  './index.html',
  './manifest-yunhai.webmanifest',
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
    caches.open(CACHE)
      // cache:'reload' 绕过 HTTP 缓存，预缓存的也必须是新版外壳
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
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
  // 导航与外壳文件统一 network-first + no-store：有网必拿新版，
  // 顺手更新离线外壳；没网才回退缓存。
  event.respondWith(
    fetch(req.url, { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(
            req.mode === 'navigate' ? './index.html' : req, copy
          )).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(
        req.mode === 'navigate' ? './index.html' : req, { ignoreSearch: true }
      ))
  );
});
