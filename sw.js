/* يحفظ ملفات الكاشير في الآيباد: يفتح فوراً ويعمل بدون إنترنت.
   - صفحة الكاشير: المحفوظة فوراً (لا انتظار للشبكة عند الفتح)، وتُحدَّث من الشبكة في الخلفية. التحديث التلقائي في app.js يحفظ الصفحة الجديدة قبل إعادة التحميل.
   - الصفحات الأخرى (شاشة العميل…): الشبكة أولاً، وإن تأخرت أكثر من ثانية ونصف يُعرض المحفوظ.
   - الملفات ذات رقم الإصدار (?v=): المحفوظ أولاً، فهي لا تتغير أبداً تحت الرقم نفسه — هذا ما يجعل الفتح فورياً.
   - باقي الملفات الثابتة (الخطوط، مكتبة Firebase، الأيقونات): المحفوظ فوراً، ويُحدَّث من الشبكة في الخلفية.
   - فحص التحديث (?u=): الشبكة دائماً. */
const CACHE = "aq-pos-v142";
const SHELL = ["./", "index.html", "fb.js", "firebase-config.js", "vendor/firebase.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/logo.png", "fonts/plex-arabic-400.woff2", "fonts/plex-latin-400.woff2", "fonts/plex-arabic-500.woff2", "fonts/plex-latin-500.woff2", "fonts/plex-arabic-600.woff2", "fonts/plex-latin-600.woff2", "fonts/plex-arabic-700.woff2", "fonts/plex-latin-700.woff2"];
const SLOW_PAGE = 1500;
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(warm).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("aq-pos-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

/* الملفات ذات الإصدار التي تحمّلها الصفحة المحفوظة: تُجهَّز مسبقاً، وتُحذف نسخها القديمة حتى لا يكبر المحفوظ */
async function warm() {
  const c = await caches.open(CACHE), r = await c.match("index.html"); if (!r) return;
  const html = await r.text(), base = new URL("index.html", self.registration.scope);
  const urls = [...html.matchAll(/(?:src|href)="([^"]+\?v=[^"]+)"/g)].map(m => new URL(m[1], base).href);
  await Promise.all(urls.map(async u => { if (!(await c.match(u))) { try { const x = await fetch(u); if (x.ok) await c.put(u, x); } catch {} } }));
  const keep = new Set(urls), names = new Set(urls.map(u => u.split("?")[0]));
  for (const k of await c.keys()) if (/[?&]v=/.test(k.url) && names.has(k.url.split("?")[0]) && !keep.has(k.url)) await c.delete(k);
}

self.addEventListener("fetch", e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || u.origin !== location.origin) return;
  /* the accounting program under acc/ has its own worker and saved copy (acc/sw.js); this one never touches it */
  if (u.pathname.includes("/acc/")) return;
  if (/[?&]u=/.test(u.search)) return;                         /* update check: straight to the network */
  const page = req.mode === "navigate" || u.pathname.endsWith("/") || u.pathname.endsWith("/index.html");
  if (page) { e.respondWith(pageReq(e, u)); return; }
  if (/[?&]v=/.test(u.search)) { e.respondWith(fixed(req)); return; }
  e.respondWith(swr(e, u));
});

/* كل صفحة تُحفظ باسمها (الكاشير index.html، وشاشة العميل board.html…) */
async function pageReq(e, u) {
  const c = await caches.open(CACHE), main = u.pathname.endsWith("/") || u.pathname.endsWith("/index.html");
  const key = main ? new URL("index.html", self.registration.scope).href : u.origin + u.pathname;
  const net = fetch(u.origin + u.pathname, { cache: "no-cache" }).then(async r => { if (r.ok) { await c.put(key, r.clone()); if (main) e.waitUntil(warm()); } return r; });
  /* the cashier page: the saved copy at once; the network refreshes it in the background for next time */
  if (main) { const hit = (await c.match(key)) || (await c.match("./")); if (hit) { e.waitUntil(net.catch(() => {})); return hit; } }
  try { return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(0), SLOW_PAGE))]); }
  catch { e.waitUntil(net.catch(() => {})); return (await c.match(key)) || (main && (await c.match("./"))) || net; }
}
/* ملف بإصدار: لا يتغير تحت الرقم نفسه */
async function fixed(req) {
  const c = await caches.open(CACHE), hit = await c.match(req.url);
  if (hit) return hit;
  try { const r = await fetch(req); if (r.ok) c.put(req.url, r.clone()); return r; }
  catch { return (await c.match(req.url, { ignoreSearch: true })) || Response.error(); }
}
/* ملف ثابت بلا إصدار: المحفوظ فوراً، والجديد يُحفظ في الخلفية للمرة القادمة */
async function swr(e, u) {
  const c = await caches.open(CACHE), key = u.origin + u.pathname, hit = await c.match(key);
  const net = fetch(key, { cache: "no-cache" }).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  try { return await net; } catch { return Response.error(); }
}
