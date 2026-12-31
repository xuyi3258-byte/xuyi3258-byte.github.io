'use strict';
/* 入口页 Service Worker：只为让入口可添加到桌面（PWA 安装条件），
   并在没网时给出入口外壳。导航 cache-first 秒出寻找页外壳，后台
   拉新版比对：内容变了就通知页面本次打开内刷新一次生效
   （2026-12-30 审计，不再等下次打开）；静态外壳 cache-first 后台更新，
   避免每次打开全量重下（2026-12-23 第二次打开奇慢根因之一：
   全外壳 no-store 重下+SW 更新重载）。外壳版本靠 CACHE 号失效，
   每次改入口必须 bump。不缓存任何机器站内页面/API。 */
const CACHE = 'yunhai-entrance-v30';
const SHELL = [
  './',
  './index.html',
  './manifest-yunhai.webmanifest',
  './manifest-home.webmanifest',
  './manifest-atlas.webmanifest',
  './icon.svg',
  './icon-global.svg',
  './cat-192.svg',
  './cat-512.svg',
  './cat-maskable.svg',
  './bg.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];
/* 离线且缓存未命中时的最小提示页：绝不 respondWith(undefined)，
   否则浏览器只会给一个空白/报错页，用户不知道发生了什么。 */
function offlineResponse(isNavigate) {
  if (!isNavigate) {
    return new Response('当前离线，这个文件还没缓存，请联网后重试。', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  const html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>云海 · 当前离线</title></head>'
    + '<body style="margin:0;min-height:100vh;display:grid;place-items:center;'
    + 'font-family:system-ui,-apple-system,sans-serif;background:#0a1730;color:#f4f9fd;text-align:center;padding:24px">'
    + '<div><h1 style="font-size:22px">当前离线</h1>'
    + '<p style="line-height:1.7">没连上网，这一页还没缓存下来。<br>连上网后点下面按钮重试。</p>'
    + '<button onclick="location.reload()" style="font-size:16px;padding:12px 28px;border:0;border-radius:999px;'
    + 'background:#f3d08e;color:#1a1d2e;font-weight:700">重新加载</button></div></body></html>';
  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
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
  if (req.mode === 'navigate') {
    // 导航 cache-first + 后台更新：桌面图标打开先秒出寻找页外壳，
    // 不等 github.io 网络（链路抖动时 network-first 会让启动图
    // 干等几十秒）；新版入口在后台拉取比对，变了通知页面刷新一次生效，
    // 靠 CACHE 号 bump 保证不长期停旧版。无缓存（首次）才等网络。
    const cachedPromise = caches.match('./index.html', { ignoreSearch: true });
    const network = fetch(req.url, { cache: 'no-store', credentials: 'same-origin' })
      .then(async (res) => {
        if (res.ok) {
          const copy = res.clone();
          const cached = await cachedPromise.catch(() => null);
          let changed = false;
          if (cached) {
            try {
              changed = (await cached.clone().text()) !== (await res.clone().text());
            } catch (e) {}
          }
          await caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
          if (changed) {
            const clients = await self.clients.matchAll({ type: 'window' }).catch(() => []);
            clients.forEach((client) => client.postMessage({ type: 'entrance-updated' }));
          }
        }
        return res;
      });
    event.respondWith(
      cachedPromise
        .then((cached) => cached || network)
        .catch(() => network.catch(() => offlineResponse(true)))
    );
    event.waitUntil(network.catch(() => {}));
    return;
  }
  // 静态外壳 cache-first + 后台更新：第二次打开直接吃缓存，
  // 新版靠 CACHE 号 bump + 导航比对通知生效。
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const network = fetch(req.url, { cache: 'no-store', credentials: 'same-origin' })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached || offlineResponse(false));
      return cached || network;
    })
  );
});
