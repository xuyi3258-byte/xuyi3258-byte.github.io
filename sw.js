'use strict';
/* 入口页 Service Worker：只为让入口可添加到桌面（PWA 安装条件），
   并在没网时给出入口外壳。导航 cache-first 秒出寻找页外壳，后台
   拉新版比对：内容变了就通知页面本次打开内刷新一次生效
   （2026-12-30 审计，不再等下次打开）；静态外壳 cache-first 后台更新，
   避免每次打开全量重下（2026-12-23 第二次打开奇慢根因之一：
   全外壳 no-store 重下+SW 更新重载）。外壳版本靠 CACHE 号失效，
   每次改入口必须 bump。不缓存任何机器站内页面/API。 */
const CACHE = 'yunhai-entrance-v43';
const SHELL_VERSION = '43';
/* v43 外壳完整性校验：新缓存写入前验证标记+版本，防把
   Netlify 暂停页/错误页缓存进去、重置后还看到暂停页。
   旧无标记缓存不判无效：继续可用（LEGACY），新版验证
   通过后才替换，渐进迁移。标记只是完整性检查非认证。 */
function isValidShell(text, contentType) {
  return typeof text === 'string'
    && (!contentType || contentType.indexOf('text/html') !== -1)
    && text.indexOf('data-yunhai-shell="1"') !== -1
    && text.indexOf('data-yunhai-version="' + SHELL_VERSION + '"') !== -1;
}
/* v40 预缓存瘦身：只留寻找页外壳必需（约 90KB）。512/maskable/apple
   大图标与重复 SVG 不再预载，桌面安装时浏览器按 manifest 按需下，
   运行时 fetch 仍会进缓存；离线寻找页照常开。 */
const SHELL = [
  './',
  './index.html',
  './manifest-yunhai.webmanifest',
  './manifest-home.webmanifest',
  './manifest-atlas.webmanifest',
  './cat-192.svg',
  './bg.svg',
  './icons/icon-192.png',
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
  event.waitUntil((async () => {
    // 先验证新外壳再安装：拿到暂停页/错误页就中止安装，
    // 旧 SW 与旧缓存原样保留，不把唯一入口弄没。
    const res = await fetch('./index.html', { cache: 'reload' });
    const text = await res.clone().text();
    if (!res.ok || !isValidShell(text, res.headers.get('content-type'))) {
      throw new Error('invalid shell');
    }
    const c = await caches.open(CACHE);
    await c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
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
  if (url.searchParams.has('probe')) return; // 探活永远走真实网络
  /* cc.cd 子域名分工（2026-12-31）：apex 只做寻找页，备用
     线路在 app./atlas. 子域名——SW scope 只在 apex、同源
     判断已保证不碰跨子域代理内容。/api/* 与旧 /app、/atlas
     路径仍绕开不缓存，SW 只管寻找页外壳本身。 */
  if (url.pathname === '/app' || url.pathname.startsWith('/app/')
      || url.pathname === '/atlas' || url.pathname.startsWith('/atlas/')
      || url.pathname.startsWith('/api/')
      || url.pathname === '/__entry_health') return;
  if (req.mode === 'navigate') {
    // 导航 cache-first + 后台更新：桌面图标打开先秒出寻找页外壳，
    // 不等 github.io 网络（链路抖动时 network-first 会让启动图
    // 干等几十秒）；新版入口在后台拉取比对，变了通知页面刷新一次生效，
    // 靠 CACHE 号 bump 保证不长期停旧版。无缓存（首次）才等网络。
    const cachedPromise = caches.match('./index.html', { ignoreSearch: true });
    const ctrl = ('AbortController' in self) ? new AbortController() : null;
    const updateTimer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
    const network = fetch(req.url, { cache: 'no-store', credentials: 'same-origin',
      signal: ctrl ? ctrl.signal : undefined })
      .then(async (res) => {
        if (updateTimer) clearTimeout(updateTimer);
        if (res.ok) {
          const text = await res.clone().text().catch(() => '');
          // 只缓存验证通过的新外壳；暂停页/错误页不入缓存，
          // 已有旧外壳继续用（LEGACY 渐进迁移）。
          if (isValidShell(text, res.headers.get('content-type'))) {
            const copy = res.clone();
            const cached = await cachedPromise.catch(() => null);
            let changed = false;
            if (cached) {
              try { changed = (await cached.clone().text()) !== text; } catch (e) {}
            }
            await caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
            if (changed) {
              const clients = await self.clients.matchAll({ type: 'window' }).catch(() => []);
              clients.forEach((client) => client.postMessage({ type: 'entrance-updated' }));
            }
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
