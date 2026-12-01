/**
 * sw.js — 오프라인 지원(네트워크 우선).
 * 온라인이면 항상 최신 파일을 받고(배포 즉시 반영), 오프라인이면 마지막으로 받은 파일로 동작합니다.
 * 데모 모드는 오프라인에서도 완전히 동작합니다. 외부 API·폰트 요청은 건드리지 않습니다.
 */
const CACHE = 'awr-v5.0.0';
const SHELL = [
  './', './index.html', './styles.css', './app.js', './icon.svg', './manifest.webmanifest',
  './js/config.js', './js/store.js', './js/ui.js', './js/markdown.js', './js/llm.js',
  './js/engine.js', './js/demo.js', './js/openai.js', './js/boot.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('awr-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined))),
  );
});
