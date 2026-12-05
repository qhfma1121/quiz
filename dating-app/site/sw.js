// 오프라인에서도 열리도록 정적 파일을 캐시해요. 파일을 바꾸면 VERSION을 올려 주세요.
const VERSION = 'cheotnun-v14';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'data.js', 'legal.js', 'icon.svg', 'manifest.webmanifest', 'fonts/Pretendard-Medium.subset.woff2', 'fonts/Pretendard-SemiBold.subset.woff2', 'fonts/Pretendard-Bold.subset.woff2', 'fonts/Pretendard-ExtraBold.subset.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))));
  self.clients.claim();
});
// 네트워크 우선, 실패하면 캐시
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // 서버 API·실시간 연결·다른 사이트(본인인증 창)는 캐시하지 않아요
  if (url.origin !== location.origin || url.pathname.includes('/api/')) return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request)));
});
