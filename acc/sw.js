/* يحفظ ملفات AQ ACC في الجهاز: يفتح البرنامج فوراً ويعمل عند انقطاع الإنترنت.
   - الصفحة نفسها: الشبكة أولاً (لتصل التحديثات فوراً) والمحفوظ عند انقطاعها أو بطئها.
   - الملفات ذات رقم الإصدار (?v=): المحفوظ أولاً، فهي لا تتغير أبداً تحت الرقم نفسه. */
const CACHE = "aq-acc-v4";
const PAGE = "index.html";
const SHELL = [PAGE, "manifest.webmanifest", "../vendor/firebase.js", "../firebase-config.js", "../ordcache.js?v=1", "../loycalc.js?v=1", "../icons/icon-192.png?v=2", "../icons/apple-touch-icon.png?v=2", "../icons/logo.png"];
const SLOW = 3500, SLOW_PAGE = 2500;   /* past this the saved copy is served while the network copy is saved for next time */

self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(warm).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("aq-acc-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("message", e => { if (e.data === "warm") e.waitUntil(warm()); });

/* the files the page loads, read from the saved page itself, so a first visit leaves everything ready for the next open */
async function warm(){
  const c = await caches.open(CACHE), r = await c.match(PAGE); if (!r) return;
  const html = await r.text(), base = new URL(PAGE, self.registration.scope);
  const urls = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+\?v=[^"]+)"/g)].map(m => new URL(m[1], base).href);
  await Promise.all(urls.map(async u => { if (!(await c.match(u))) { try { const x = await fetch(u); if (x.ok) await c.put(u, x); } catch(e){} } }));
  /* drop the earlier versions of the same files, so the saved copy does not grow with every update */
  const keep = new Set(urls), names = new Set(urls.map(u => u.split("?")[0]));
  for (const k of await c.keys()) if (versioned(new URL(k.url)) && names.has(k.url.split("?")[0]) && !keep.has(k.url)) await c.delete(k);
}

const versioned = u => /[?&]v=/.test(u.search);
const isPage = (req, u) => req.mode === "navigate" || u.pathname.endsWith("/acc/") || u.pathname.endsWith("/acc/index.html");

self.addEventListener("fetch", e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || u.origin !== location.origin) return;
  /* only the accounting program and the shared files it imports; the cashier keeps its own worker */
  const ours = u.pathname.includes("/acc/") || /\/(vendor\/firebase\.js|firebase-config\.js|ordcache\.js|loycalc\.js|icons\/[^/]+)$/.test(u.pathname);
  if (!ours || u.pathname.endsWith("/acc/sw.js")) return;
  if (isPage(req, u)) { e.respondWith(page(e)); return; }
  if (versioned(u)) { e.respondWith(fixed(req)); return; }
  e.respondWith(fresh(req, u));
});

/* the page: network first; a slow or absent network gets the saved copy at once and the fresh copy is saved behind it */
async function page(e){
  const c = await caches.open(CACHE);
  const net = fetch(e.request.url.split("#")[0], { cache: "no-cache" }).then(async r => { if (r.ok) { await c.put(PAGE, r.clone()); e.waitUntil(warm()); } return r; });
  const saved = c.match(PAGE);
  try {
    return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(0), SLOW_PAGE))]);
  } catch(err) {
    e.waitUntil(net.catch(() => {}));
    return (await saved) || net.catch(() => new Response("<meta charset=utf-8><body style='font:16px system-ui;padding:40px;text-align:center'>لا يوجد اتصال بالإنترنت — افتح البرنامج مرة واحدة متصلاً ليُحفظ في الجهاز.<br><br><span dir=ltr>No internet connection — open AQ ACC once while online so it is saved on this device.</span></body>", { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }));
  }
}
/* a versioned file never changes: the saved copy, else the network (and save it) */
async function fixed(req){
  const c = await caches.open(CACHE), hit = await c.match(req.url);
  if (hit) return hit;
  try { const r = await fetch(req); if (r.ok) c.put(req.url, r.clone()); return r; }
  catch(e){ return (await c.match(req.url, { ignoreSearch: true })) || Response.error(); }
}
/* any other file: network first (fresh code reaches every device), the saved copy when offline */
async function fresh(req, u){
  const c = await caches.open(CACHE), key = u.origin + u.pathname;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), SLOW);
    const r = await fetch(req, { signal: ctl.signal, cache: "no-cache" }); clearTimeout(t);
    if (r.ok && r.type === "basic") c.put(key, r.clone());
    return r;
  } catch(e){ return (await c.match(key)) || Response.error(); }
}
