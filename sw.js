const CACHE_NAME = 'mind-keep-v1';
const ASSETS = [
  './',
  './index.html',
  './index.css',
  './app.js',
  './db.js',
  './gemini.js',
  './manifest.json'
];

// インストール時にアセットをキャッシュ
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS);
    }).then(() => self.skipWaiting())
  );
});

// アクティベート時に古いキャッシュを削除
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// リクエスト発生時にキャッシュから応答、なければネットワークから取得
self.addEventListener('fetch', (e) => {
  // 外部API（Gemini等）や外部CDNのリクエストはキャッシュしないように除外
  if (!e.request.url.startsWith(self.location.origin)) {
    return;
  }
  
  e.respondWith(
    caches.match(e.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(e.request).then((response) => {
        // レスポンスが正常ならクローンしてキャッシュに入れる（動的キャッシュ）
        if (!response || response.status !== 200 || response.type !== 'basic') {
          return response;
        }
        const responseToCache = response.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(e.request, responseToCache);
        });
        return response;
      }).catch(() => {
        // オフライン時のフォールバックなどが必要ならここで処理
      });
    })
  );
});
