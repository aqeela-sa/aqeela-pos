/* The cashier's past days kept on this device (IndexedDB), shared by Cashier AQ (reports, manager console) and AQ ACC.
   Firebase counts one read for every order sent from the server, so a month's report used to cost the whole month each time.
   Here a business day is read from the server once; when it is at least two days old and has no unpaid order and no open
   shift, it is sealed on the device and later reports read it from the device (no Firebase reads).
   A sealed day is kept right by:
   - «upd» (server time) that every new version of the cashier writes on each order it creates or changes: before each use the
     device asks only for the orders changed since its last look and patches its sealed days (a late upload from an iPad that
     was offline, a type changed from the reports, a test mark…);
   - a revision number the owner's tools raise when they delete orders or mark a shift as test (config/main.ordRev for the
     cashier, acc_settings/main.posRev for AQ ACC): a device that sees a new number forgets its days and reads them again;
   - V below: raising it makes every device read its days again after an update. */
const V = 1;
const DAY = 864e5;
const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
export const addDay = (s, k) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + k); return ymd(d); };
/* Firestore timestamps (savedAt, upd) become milliseconds, so a day is plain data on the device */
const ms = v => v && typeof v.toMillis === "function" ? v.toMillis() : v && typeof v.seconds === "number" ? v.seconds * 1000 + Math.round((v.nanoseconds || 0) / 1e6) : v;
const flat = o => { const x = { ...o }; for (const k in x) if (x[k] && typeof x[k] === "object" && (typeof x[k].toMillis === "function")) x[k] = ms(x[k]); return x; };

function idb(name) {
  return new Promise(res => {
    try {
      if (typeof indexedDB === "undefined") return res(null);
      const q = indexedDB.open(name, 1);
      q.onupgradeneeded = () => { const d = q.result; if (!d.objectStoreNames.contains("days")) d.createObjectStore("days"); if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta"); };
      q.onsuccess = () => res(q.result); q.onerror = q.onblocked = () => res(null);
      setTimeout(() => res(null), 4000);
    } catch (e) { res(null); }
  });
}
const done = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

/* F: the Firebase functions (collection, query, where, getDocs), db: the Firestore instance.
   o.name: the device database name; o.today(): the current business day; o.rev(): the owner's revision (undefined while unknown);
   o.who(): the signed-in account (a different account starts empty) */
export function orderDays(F, db, o) {
  let base = null, meta = null, ready = null, lastSync = 0, syncing = null;
  const mem = new Map();
  const tx = (store, mode) => base.transaction(store, mode).objectStore(store);
  const putMeta = () => { if (base) try { tx("meta", "readwrite").put(meta, "m"); } catch (e) {} };
  async function clear() {
    mem.clear();
    if (base) try { await done(tx("days", "readwrite").clear()); } catch (e) {}
  }
  async function open() {
    base = await idb(o.name);
    try { meta = base ? await done(tx("meta", "readonly").get("m")) : null; } catch (e) { meta = null; }
    const who = String(o.who() || "");
    if (!meta || meta.v !== V || meta.who !== who) { await clear(); meta = { v: V, who, rev: null, mark: Date.now() - 36e5 }; putMeta(); }
  }
  const init = () => ready || (ready = open());
  /* the owner deleted orders or marked a shift as test since this device sealed its days: read them again */
  async function checkRev() {
    const r = o.rev(); if (r === undefined) return;
    const s = r == null ? "" : String(r);
    if (meta.rev !== s) { if (meta.rev !== null) await clear(); meta.rev = s; meta.mark = Math.min(meta.mark || Date.now(), Date.now() - 36e5); putMeta(); }
  }
  async function getDay(d) {
    if (mem.has(d)) return mem.get(d);
    if (!base) return null;
    try { const r = await done(tx("days", "readonly").get(d)); if (r) mem.set(d, r); return r || null; } catch (e) { return null; }
  }
  function putDay(r) { mem.set(r.day, r); if (base) try { tx("days", "readwrite").put(r, r.day); } catch (e) {} }

  /* the orders changed since the last look (by server time, with two minutes of overlap) go into the sealed days they belong to */
  async function sync(force) {
    await init(); await checkRev();
    if (syncing) return syncing;
    if (!force && Date.now() - lastSync < 60e3) return 0;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;
    syncing = (async () => {
      let n = 0;
      try {
        const q = await F.getDocs(F.query(F.collection(db, "orders"), F.where("upd", ">", new Date((meta.mark || 0) - 120e3))));
        if (q.metadata && q.metadata.fromCache) return 0;
        let top = meta.mark || 0;
        for (const x of q.docs) {
          const ord = flat({ id: x.id, ...x.data() }), u = ms(x.data().upd); if (typeof u === "number" && u > top) top = u;
          const r = ord.day && await getDay(ord.day); if (!r) continue;
          const i = r.orders.findIndex(z => z.id === ord.id);
          if (i >= 0) r.orders[i] = ord; else r.orders.push(ord);
          /* an order still unpaid on a sealed day: the day is read again from the server next time */
          if (ord.status === "open") { mem.delete(r.day); if (base) try { tx("days", "readwrite").delete(r.day); } catch (e) {} }
          else putDay(r);
          n++;
        }
        meta.mark = top; lastSync = Date.now(); putMeta();
      } catch (e) { console.warn("ordcache sync", e && (e.code || e.message)); }
      return n;
    })();
    try { return await syncing; } finally { syncing = null; }
  }

  /* every order and shift whose day is a … b: sealed days from the device, the rest from the server (one read per document) */
  async function range(a, b) {
    await sync();
    const seal = addDay(o.today(), -2), out = { orders: [], shifts: [] }, miss = [];
    for (let d = a; d <= b; d = addDay(d, 1)) {
      const r = d <= seal ? await getDay(d) : null;
      if (r) { out.orders.push(...r.orders); out.shifts.push(...r.shifts); } else miss.push(d);
    }
    /* the missing days in runs of consecutive days, one query each for orders and shifts */
    const runs = [];
    for (const d of miss) { const L = runs[runs.length - 1]; if (L && addDay(L[1], 1) === d) L[1] = d; else runs.push([d, d]); }
    await Promise.all(runs.map(async ([x, y]) => {
      const q = (c) => F.getDocs(F.query(F.collection(db, c), F.where("day", ">=", x), F.where("day", "<=", y)));
      const [so, ss] = await Promise.all([q("orders"), q("shifts")]);
      const live = !(so.metadata && so.metadata.fromCache) && !(ss.metadata && ss.metadata.fromCache);
      const by = new Map();
      for (let d = x; d <= y; d = addDay(d, 1)) by.set(d, { day: d, orders: [], shifts: [] });
      so.docs.forEach(z => { const v = flat({ id: z.id, ...z.data() }), r = by.get(v.day); if (r) r.orders.push(v); });
      ss.docs.forEach(z => { const v = flat({ id: z.id, ...z.data() }), r = by.get(v.day); if (r) r.shifts.push(v); });
      for (const r of by.values()) {
        out.orders.push(...r.orders); out.shifts.push(...r.shifts);
        if (live && r.day <= seal && !r.orders.some(z => z.status === "open") && !r.shifts.some(z => z.status === "open")) putDay({ ...r, at: Date.now() });
      }
    }));
    return out;
  }
  /* forget every sealed day on this device (after the owner deletes orders, or on signing out) */
  async function wipe() { await init(); await clear(); meta.mark = Date.now() - 36e5; putMeta(); }
  return { range, sync: () => sync(true), wipe, ready: init };
}
export const DAY_MS = DAY;
