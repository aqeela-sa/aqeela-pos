/* The loyalty stamp card, computed from a customer's own orders (shared by Cashier AQ, its manager console and AQ ACC).
   Every paid order carrying the customer's phone is a stamp (at least the minimum amount, one a day if the owner chose so; not
   Lokit / HungerStation orders, not the order a reward was used on). Every «every» stamps complete the card and make a reward.
   A reward is valid «expDays» days from the business day it was earned (rewards earned before the rule began, «expFrom», count
   from that day), and the oldest valid reward is the one used first; an expired reward is gone. Rewards can be put off and pile
   up, but only one is used a business day (usedToday tells the cashier). Nothing is stored apart: the same orders give the same
   card on every device. Staff numbers collect nothing. */
const AGG = ["lokit", "hunger"];
export const LOY_EXP_DAYS = 60, LOY_EXP_FROM = "2026-12-15";
const addD = (d, n) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const localDay = () => { const t = new Date(); return new Date(t.getTime() - t.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
/* today: the business day to judge expiry and «used today» by (the cashier passes its own; default: this device's date) */
export function loyCalc(orders, c, test = false, today = localDay()) {
  const every = Math.max(2, Math.round(+c.every) || 8);
  const expDays = c.expDays == null || c.expDays === "" ? LOY_EXP_DAYS : Math.max(0, Math.round(+c.expDays) || 0), expFrom = c.expFrom || LOY_EXP_FROM;
  const ph = (orders || []).find(o => o && o.phone)?.phone;
  if (ph && (c.staff || []).includes(ph)) return { earned: 0, used: 0, bal: 0, rewards: 0, stamps: 0, every, last: 0, R: [], next: "", expired: 0, usedToday: false, staff: true };
  const seen = new Set(), days = new Set(); let earned = 0, used = 0, last = 0, stamps = 0, expired = 0, usedToday = false;
  const R = []; /* the valid rewards, oldest first: { day earned, exp = the last day it can be used ("" = no expiry) } */
  const drop = day => { while (R.length && R[0].exp && R[0].exp < day) { R.shift(); expired++; } };
  [...(orders || [])].sort((a, b) => (a.ts || 0) - (b.ts || 0)).forEach(o => {
    if (!o || seen.has(o.id)) return; seen.add(o.id);
    if (!!o.test !== !!test || o.status === "void" || o.status === "open") return;
    if (c.from && (o.day || "") < c.from) return;
    drop(o.day || "");
    if (o.discount && o.discount.by === "loyalty") { used++; R.shift(); if (o.day === today) usedToday = true; return; }
    if (AGG.includes(o.type) || +o.total < +c.min) return;
    /* the test mode (training) does not keep «one a day», so a reward can be reached in one session */
    if (c.perDay && !test) { if (days.has(o.day)) return; days.add(o.day); }
    earned++; last = Math.max(last, o.ts || 0);
    if (++stamps >= every) { stamps = 0; const d = o.day || today, base = d < expFrom ? expFrom : d; R.push({ day: d, exp: expDays ? addD(base, expDays) : "" }); }
  });
  drop(today);
  return { earned, used, bal: R.length * every + stamps, rewards: R.length, stamps, every, last, R, next: R.length ? R[0].exp : "", expired, usedToday };
}
/* what one reward is worth in riyals: the fixed amount, or for a percentage the share of the customer's average order, kept
   under the owner's ceiling (max, in riyals) */
export const loyRewardValue = (c, avg) => c.kind === "pct" ? Math.min(Math.round((+avg || 0) * (+c.value || 0)) / 100, +c.max > 0 ? +c.max : Infinity) : +c.value || 0;
