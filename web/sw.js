// DriveMenu service worker: installable app + notifications.
// The POS screen and the static files it needs are cached so selling keeps working without internet. API/data is never cached here.
const CACHE = 'dm-pos-v3';
const POS_FILES = ['/pos', '/assets/app.css', '/assets/config.js', '/assets/i18n.js', '/assets/i18n-extra.js', '/assets/i18n-platform.js', '/assets/common.js', '/assets/pwa.js', '/assets/pinpad.js', '/assets/font-staff.css', '/assets/fonts/Tajawal-Regular.woff', '/assets/fonts/Tajawal-Medium.woff', '/assets/fonts/Tajawal-Bold.woff', 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js'];
const OFFLINE_HTML = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DriveMenu</title>' +
  '<body style="font-family:system-ui,sans-serif;background:#FBF7F2;color:#1C1A17;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center">' +
  '<div><div style="font-size:48px">📡</div><h2>لا يوجد اتصال بالإنترنت</h2><p>No internet connection</p>' +
  '<button onclick="location.reload()" style="padding:12px 20px;border:0;border-radius:12px;background:#E2552B;color:#fff;font-size:16px;font-weight:700">إعادة المحاولة · Retry</button></div></body></html>';

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => Promise.all(POS_FILES.map(u => c.add(u).catch(() => {}))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('dm-pos-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

// network first, cached copy when offline
function netFirst(req, key) {
  return fetch(req).then(res => { if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key || req, copy)); } return res; })
    .catch(() => caches.match(key || req, { ignoreSearch: true }).then(hit => hit || Promise.reject(new Error('offline'))));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate' && url.origin === self.location.origin && (url.pathname === '/pos' || url.pathname === '/pos.html')) {
    e.respondWith(netFirst(req, '/pos').catch(() => new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
    return;
  }
  if (POS_FILES.includes(url.origin === self.location.origin ? url.pathname : req.url)) { e.respondWith(netFirst(req, url.origin === self.location.origin ? url.pathname : req.url)); return; }
  if (req.mode !== 'navigate') return;
  e.respondWith(fetch(req).catch(() => new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/cashier';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (new URL(c.url).pathname === new URL(url, self.location.origin).pathname && 'focus' in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
