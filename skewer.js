/* «السيخ اليومي» — the day's shawarma skewers (meat and chicken), shared by Cashier AQ and its manager console.
   At the shift's opening the operations manager records the raw kilos put on each skewer (and any skewer added later); at the
   close, what is left (thrown away). From the cashier's own orders and the grams each item takes, the program keeps a live
   estimate of what is left on each skewer and when it will run out at the current pace, warns before it runs out, and records
   when it ran out. Each closed day teaches it the real kilos per item sold (the «factor»), and from the days kept it suggests
   how much to put on tomorrow. Everything here is computation: the records live on the shift (shifts/{id}.sk). */

export const SK_T = { meat: "لحم", chicken: "دجاج" };
export const SK_KEYS = ["meat", "chicken"];
export const SK_DEF = { on: false, close: "01:00", lead: 45, staff: ["هاشم", "جنيد"], items: {}, defG: { meat: 150, chicken: 150 } };
export const skCfg = c => ({ ...SK_DEF, ...(c || {}), defG: { ...SK_DEF.defG, ...((c && c.defG) || {}) }, items: { ...((c && c.items) || {}) },
  staff: (c && Array.isArray(c.staff) && c.staff.length) ? c.staff : SK_DEF.staff });
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;

/* the grams (raw) the orders took of each kind: every item and every addition linked to meat or chicken, × quantity.
   Counted: paid orders and orders sent to the kitchen not yet paid (the meat is cut either way); not voided ones */
export function skUse(orders, cfg) {
  const c = skCfg(cfg), out = { meat: { g: 0, units: 0, last: 0, pts: [] }, chicken: { g: 0, units: 0, last: 0, pts: [] } };
  for (const o of orders || []) {
    if (!o || o.status === "void") continue;
    const add = (id, qty) => { const m = c.items[id]; if (!m || !out[m.t]) return 0;
      const g = (+m.g > 0 ? +m.g : +c.defG[m.t] || 0) * qty; out[m.t].g += g; out[m.t].units += qty; out[m.t].last = Math.max(out[m.t].last, o.ts || 0); return g; };
    const per = { meat: 0, chicken: 0 };
    for (const l of o.lines || []) {
      const q = +l.qty || 0; let m = c.items[l.id]; if (m && per[m.t] != null) per[m.t] += add(l.id, q);
      for (const md of l.mods || []) { m = c.items[md.id]; if (m && per[m.t] != null) per[m.t] += add(md.id, q); }
    }
    SK_KEYS.forEach(t => { if (per[t]) out[t].pts.push([o.ts || 0, per[t]]); });
  }
  SK_KEYS.forEach(t => out[t].pts.sort((a, b) => a[0] - b[0]));
  return out;
}
export const skLoaded = (sh, t) => r2(((sh && sh.sk && sh.sk[t] && sh.sk[t].loads) || []).reduce((s, x) => s + (+x.kg || 0), 0));
/* the closing time after the shift opened ("01:00" = the next night at 1) */
export function skCloseTs(openedAt, close) {
  const [h, m] = String(close || "01:00").split(":").map(Number), d = new Date(openedAt);
  d.setHours(h || 0, m || 0, 0, 0); if (d.getTime() <= openedAt) d.setDate(d.getDate() + 1); return d.getTime();
}
/* the real kilos against the grams set for the items, learned from the closed days (median of the last 10, kept between ½ and 2) */
export function skFactor(rows, t) {
  const R = (rows || []).filter(r => r[t] && r[t].loaded > 0 && r[t].left != null && r[t].theo > 0).slice(-10).map(r => r[t].consumed / r[t].theo).sort((a, b) => a - b);
  if (!R.length) return 1;
  const m = R.length % 2 ? R[(R.length - 1) / 2] : (R[R.length / 2 - 1] + R[R.length / 2]) / 2;
  return Math.min(2, Math.max(0.5, m));
}
/* where each skewer stands now */
export function skStatus(sh, orders, cfg, now, factors) {
  const c = skCfg(cfg), U = skUse(orders, c), closeTs = skCloseTs((sh && sh.openedAt) || now, c.close), res = {};
  for (const t of SK_KEYS) {
    const loaded = skLoaded(sh, t), f = (factors && factors[t]) || 1, u = U[t];
    const used = r2(u.g * f / 1000), left = r2(loaded - used), outAt = (sh && sh.sk && sh.sk.out && sh.sk.out[t]) || 0;
    /* the pace: the last 90 minutes, or since the skewer was loaded when that is shorter */
    const firstLoad = Math.min(...(((sh && sh.sk && sh.sk[t] && sh.sk[t].loads) || []).map(x => x.at || now)), now);
    const from = Math.max(now - 90 * 60e3, firstLoad), span = Math.max(20 * 60e3, now - from);
    const recent = u.pts.filter(p => p[0] >= from).reduce((s, p) => s + p[1], 0) * f / 1000, rate = r2(recent / (span / 36e5));
    const eta = outAt ? outAt : left <= 0 ? now : rate > 0 ? Math.round(now + left / rate * 36e5) : 0;
    let state = !loaded ? "none" : outAt || left <= 0 ? "out" : "ok";
    if (state === "ok" && eta && eta < closeTs - c.lead * 60e3) state = eta - now < 60 * 60e3 || left / loaded < 0.15 ? "bad" : "warn";
    res[t] = { loaded, used, left: Math.max(0, left), pct: loaded ? Math.max(0, Math.min(1, left / loaded)) : 0, rate, eta, out: outAt, last: u.last, units: u.units, state, closeTs };
  }
  return res;
}
/* one closed shift, for the history: loaded, left (thrown away), consumed, the grams set × sold (theo), and the demand
   (when it ran out early, the consumption stretched to the whole opening time, at most ×1.6) */
export function skDay(sh, orders, cfg) {
  const c = skCfg(cfg), U = skUse(orders, c), row = { day: sh.day, id: sh.id, openedAt: sh.openedAt, by: (sh.sk && sh.sk.by) || "" };
  const closeTs = sh.closedAt || skCloseTs(sh.openedAt, c.close);
  for (const t of SK_KEYS) {
    const loaded = skLoaded(sh, t), leftRec = sh.sk && sh.sk.left && sh.sk.left[t], left = leftRec == null ? null : +leftRec;
    const outAt = (sh.sk && sh.sk.out && sh.sk.out[t]) || 0, ranOut = !!outAt || (left === 0 && loaded > 0);
    const consumed = left == null ? null : r2(Math.max(0, loaded - left)), end = outAt || (ranOut ? U[t].last : 0);
    const stretch = ranOut && end > sh.openedAt ? Math.min(1.6, Math.max(1, (closeTs - sh.openedAt) / (end - sh.openedAt))) : 1;
    row[t] = { loaded, left, consumed, theo: r2(U[t].g / 1000), units: U[t].units, last: U[t].last, out: outAt, ranOut, end,
      lostMin: ranOut && end ? Math.max(0, Math.round((closeTs - end) / 60e3)) : 0, demand: consumed == null ? null : r2(consumed * stretch) };
  }
  return row;
}
/* tomorrow's suggestion: the demand of the same weekday (up to the last 4), else the last 7 days, + 5 %, to the half kilo */
export function skSuggest(rows, t, dow) {
  const R = (rows || []).filter(r => r[t] && r[t].demand > 0);
  const same = R.filter(r => new Date(r.day + "T12:00:00").getDay() === dow).slice(-4), use = same.length >= 2 ? same : R.slice(-7);
  if (!use.length) return null;
  const avg = use.reduce((s, r) => s + r[t].demand, 0) / use.length;
  return { kg: Math.ceil(avg * 1.05 * 2) / 2, n: use.length, sameDay: use === same, avg: r1(avg) };
}
