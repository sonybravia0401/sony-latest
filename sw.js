'use strict';
/* 离线缓存：页面壳缓存优先，数据网络优先并保留最近一份（适配 GitHub Pages 子路径） */
const CACHE = 'sony-mobile-gh-v1';
const BASE = new URL('./', self.location.href).href;
const DATA_URL = new URL('data.json', BASE).href;
const DATA_PATH = new URL(DATA_URL).pathname;
const SHELL = [BASE, BASE + 'manifest.webmanifest', BASE + 'icon-192.png', BASE + 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(SHELL.map((u) => fetch(u).then((r) => {
        if (r && r.ok) return c.put(u, r);
      }).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 数据文件：网络优先，成功就更新缓存；断网时用上次的数据
  if (url.pathname === DATA_PATH) {
    e.respondWith(
      fetch(req, {cache: 'no-store'}).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(DATA_URL, copy));
        }
        return res;
      }).catch(() => caches.match(DATA_URL).then((hit) => {
        if (!hit) {
          return new Response(JSON.stringify({ error: 'offline', items: [] }), {
            status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' }
          });
        }
        return new Response(hit.body, {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Sony-Cache': '1' }
        });
      }))
    );
    return;
  }

  // 页面导航：网络优先，断网回退缓存的首页
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(BASE, copy));
        return res;
      }).catch(() => caches.match(BASE, { ignoreSearch: true }).then((hit) => hit || new Response('当前没有网络', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      })))
    );
    return;
  }

  // 静态资源：缓存优先
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
