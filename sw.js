/* 2027-01-01 站长：图片缓存 Service Worker。
   只做一件事：同源站内 /assets/ 下的图片（webp/jpg/png/gif/avif）命中本地缓存就直接返回，
   没命中才联网下载并顺手存一份 —— 解决「GitHub Pages 图片缓存只有 10 分钟、每次刷新都重新下载」。
   HTML / JSON / JS / CSS 一律不拦，帖子更新照常即时生效。
   缓存名带版本号：以后要强制清空，把 CACHE 的 v1 改成 v2 再推一次即可。 */
var CACHE = 'mrhx-img-v1';
var MAX = 600;            // 最多缓存 600 张（约 20~40MB）
var TRIM_EVERY = 25;      // 每新增 25 张才检查一次要不要清
var IMG_RE = /\/assets\/.*\.(webp|png|jpe?g|gif|avif)$/i;
var puts = 0;

self.addEventListener('install', function () { self.skipWaiting(); });

self.addEventListener('activate', function (e) {
  e.waitUntil((function () {
    return caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf('mrhx-img-') === 0 && k !== CACHE;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); });
  })());
});

function trim(cache) {
  return cache.keys().then(function (keys) {
    if (keys.length <= MAX) return;
    var drop = keys.length - Math.floor(MAX * 0.8);   // 删到 480 张，避免每张都删
    return Promise.all(keys.slice(0, drop).map(function (k) { return cache.delete(k); }));
  }).catch(function () {});
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (!IMG_RE.test(url.pathname)) return;
  if (req.headers.get('range')) return;   // 视频分片之类的 Range 请求不碰
  e.respondWith(cacheFirst(req));
});

function cacheFirst(req) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(req, { ignoreVary: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok) {
          cache.put(req, res.clone()).then(function () {
            puts++;
            if (puts % TRIM_EVERY === 0) trim(cache);
          }).catch(function () {});
        }
        return res;
      }).catch(function (err) {
        return cache.match(req).then(function (old) { if (old) return old; throw err; });
      });
    });
  });
}
