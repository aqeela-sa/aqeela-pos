/* مراقب السرعة الصامت — Cashier AQ
   يقيس على الجهاز نفسه، بدون أي شيء يظهر للكاشير:
   • tap→screen: من لمسة الإصبع حتى تظهر النتيجة على الشاشة (إضافة صنف، الدفع، تغيير الشاشة)
   • save: كم يأخذ السيرفر ليؤكد حفظ الطلب
   • boot: من فتح البرنامج حتى تصير الشاشة جاهزة
   يحفظ آخر القراءات في الجهاز، ويُرفق ملخصها بالوردية (shifts/{id}.perf) فيراه المدير في «سرعة البرنامج». */
const KEY = "aqperf", MAX = 300;
let lastTap = 0;
addEventListener("pointerdown", () => { lastTap = performance.now(); }, true);
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; } };
let D = load(), dirty = false;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch {} };
/* add one reading (ms) */
export function perfAdd(name, ms) {
  if (!(ms >= 0) || ms > 120000) return;
  const a = D[name] || (D[name] = []); a.push(Math.round(ms)); if (a.length > MAX) a.splice(0, a.length - MAX);
  dirty = true; clearTimeout(perfAdd.t); perfAdd.t = setTimeout(save, 1500);
}
/* the time from the last tap until the screen has painted what the tap did (two frames: the change is on the screen) */
export function perfTap(name, from) {
  const t0 = from ?? lastTap; if (!t0 || performance.now() - t0 > 3000) return;
  requestAnimationFrame(() => requestAnimationFrame(() => perfAdd(name, performance.now() - t0)));
}
/* how long a promise (a save to the server) takes; skipped offline */
export function perfWait(name, p) { if (!navigator.onLine) return p; const t0 = performance.now(); p.then(() => perfAdd(name, performance.now() - t0), () => {}); return p; }
let booted = false;
export function perfBoot() { if (booted) return; booted = true; requestAnimationFrame(() => requestAnimationFrame(() => perfAdd("boot", performance.now()))); }
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };
/* the summary kept on the shift: per measure the count, median, slowest 10% and the worst, of the readings since `since` */
export function perfSummary(since = 0) {
  const out = {};
  /* the cashier's own readings only: the manager console's page timings on the same device («page:…») stay out of the shift */
  for (const [k, a0] of Object.entries(D)) { if (k.startsWith("page:")) continue; const a = since ? a0.slice(-(since[k] ?? a0.length)) : a0; if (!a.length) continue;
    out[k] = { n: a.length, med: q(a, .5), p90: q(a, .9), max: Math.max(...a) }; }
  const ua = navigator.userAgent;
  out._dev = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "?";
  out._mem = navigator.deviceMemory || null; out._cpu = navigator.hardwareConcurrency || null; out._at = Date.now();
  return out;
}
export const perfDirty = () => { const d = dirty; dirty = false; return d; };
/* after a shift closes: its readings start again; the console's page timings are kept */
export const perfReset = () => { D = Object.fromEntries(Object.entries(D).filter(([k]) => k.startsWith("page:"))); save(); };
export const perfRaw = () => D;
