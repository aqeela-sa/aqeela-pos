/* «السيخ اليومي» — the day's shawarma skewers (meat and chicken), shared by Cashier AQ and its manager console.
   The cashier records only: the raw kilos put on each skewer at the shift's opening, any skewer added during the shift, and at
   the close what is left (thrown away). The cashier sees no estimate and gets no warning. The manager console works out, from
   the cashier's own orders and the raw grams set for each item (the recipe): the last order of each kind, the real consumption
   (loaded − left), what the recipe says the sold items took, and the difference (negative = a shortfall: more meat or chicken
   went than the items sold account for — the recipe is wrong, or something is not right).
   The records live on the shift (shifts/{id}.sk): { by, at, meat: { loads: [{ kg, at, by }] }, chicken: {…}, left, leftAt, leftBy, cfg }. */

export const SK_T = { meat: "لحم", chicken: "دجاج" };
export const SK_KEYS = ["meat", "chicken"];
/* cooked: the grams of the recipe are the weight after grilling (what goes in the sandwich); the raw kilos are found by the loss on
   the fire (loss %, e.g. chicken 37, meat 30): raw = cooked ÷ (1 − loss). A recipe saved before this (no «cooked») is raw grams. */
export const SK_DEF = { on: false, items: {}, defG: { meat: 150, chicken: 150 }, cooked: false, loss: { meat: 30, chicken: 37 }, price: { meat: 0, chicken: 0 } };
export const skCfg = c => ({ ...SK_DEF, ...(c || {}), cooked: !!(c && c.cooked), defG: { ...SK_DEF.defG, ...((c && c.defG) || {}) }, loss: { ...SK_DEF.loss, ...((c && c.loss) || {}) }, price: { ...SK_DEF.price, ...((c && c.price) || {}) }, items: { ...((c && c.items) || {}) } });
/* the raw grams of one unit of an item (or of the kind's default) */
export const skRawG = (c, t, g) => { const v = +g > 0 ? +g : +c.defG[t] || 0, l = Math.min(90, Math.max(0, +c.loss[t] || 0)); return c.cooked ? v / (1 - l / 100) : v; };
const r2 = v => Math.round(v * 100) / 100;

/* the raw grams the orders took of each kind (by the recipe): every item and every addition linked to meat or chicken, × quantity.
   Counted: paid orders and orders sent to the kitchen not yet paid (the meat is cut either way); not voided ones */
/* also the sales of each kind (v): an item of meat or chicken with its price and its additions that are not themselves meat or
   chicken (cheese, fries…), and an addition of meat or chicken («زيادة لحم») by its own price; after the order's discount */
export function skUse(orders, cfg) {
  const c = skCfg(cfg), out = { meat: { g: 0, units: 0, last: 0, v: 0 }, chicken: { g: 0, units: 0, last: 0, v: 0 } };
  for (const o of orders || []) {
    if (!o || o.status === "void") continue;
    const f = +o.subtotal > 0 ? (+o.total || 0) / +o.subtotal : 1;
    const add = (id, qty, val) => { const m = c.items[id]; if (!m || !out[m.t]) return false;
      out[m.t].g += skRawG(c, m.t, m.g) * qty; out[m.t].units += qty; out[m.t].last = Math.max(out[m.t].last, o.ts || 0); out[m.t].v += val * f; return true; };
    for (const l of o.lines || []) {
      const q = +l.qty || 0, mods = l.mods || [], plain = mods.filter(md => !(c.items[md.id] && out[c.items[md.id].t]));
      add(l.id, q, q * ((+l.price || 0) + plain.reduce((s, md) => s + (+md.price || 0), 0)));
      for (const md of mods) add(md.id, q, q * (+md.price || 0));
    }
  }
  return out;
}
export const skLoads = (sh, t) => (sh && sh.sk && sh.sk[t] && sh.sk[t].loads) || [];
export const skLoaded = (sh, t) => r2(skLoads(sh, t).reduce((s, x) => s + (+x.kg || 0), 0));

/* one shift (open or closed): per kind, the opening skewer, the skewers added during the shift, the total, what was left (null
   while the shift is open), the real consumption, what the recipe says, the difference, and the last order. A closed shift is
   measured with the recipe it was closed with (kept on the shift), so a later change of the grams does not rewrite past days. */
/* the purchase price of a raw kilo (price) gives the cost of the day, of what was left, and of a shortfall in riyals; a day closed
   before prices were set takes today's prices */
export function skDay(sh, orders, cfg) {
  const c = skCfg((sh && sh.sk && sh.sk.cfg) || cfg), U = skUse(orders, c), sk = (sh && sh.sk) || {}, cn = skCfg(cfg);
  const pr = t => +(c.price && +c.price[t] ? c.price[t] : cn.price[t]) || 0;
  const row = { day: sh.day, id: sh.id, openedAt: sh.openedAt, closedAt: sh.closedAt || 0, by: sk.by || "", at: sk.at || 0, leftBy: sk.leftBy || "" };
  for (const t of SK_KEYS) {
    const L = skLoads(sh, t), first = L.length && sk.at && L[0].at === sk.at ? L[0] : null;
    const open = first ? r2(+first.kg || 0) : 0, adds = first ? L.slice(1) : L, loaded = skLoaded(sh, t);
    const leftRec = sk.left && sk.left[t], left = leftRec == null ? null : r2(+leftRec);
    const consumed = left == null ? null : r2(Math.max(0, loaded - left)), theo = r2(U[t].g / 1000);
    const diff = consumed == null || !loaded ? null : r2(theo - consumed);
    const v = r2(U[t].v);
    row[t] = { open, adds: adds.map(x => ({ kg: r2(+x.kg || 0), at: x.at || 0, by: x.by || "" })), loaded, left, consumed, theo, diff,
      pct: diff == null || !consumed ? null : r2(diff / consumed * 100), units: U[t].units, last: U[t].last,
      v, perKg: consumed ? r2(v / consumed) : null, price: pr(t),
      cost: consumed == null ? null : r2(consumed * pr(t)), wasteV: left == null ? null : r2(left * pr(t)), diffV: diff == null ? null : r2(diff * pr(t)),
      costPct: consumed && v ? r2(consumed * pr(t) / v * 100) : null, gainKg: consumed && pr(t) ? r2(v / consumed - pr(t)) : null };
  }
  return row;
}
