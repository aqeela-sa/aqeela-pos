/* The loyalty stamp card, computed from a customer's own orders (shared by Cashier AQ, its manager console and AQ ACC).
   Every paid order carrying the customer's phone is a stamp (at least the minimum amount, one a day if the owner chose so; not
   Lokit / HungerStation orders, not the order a reward was used on). Every «every» stamps make a reward; a used reward takes its
   stamps back. Nothing is stored apart: the same orders give the same card on every device. Staff numbers collect nothing. */
const AGG = ["lokit", "hunger"];
export function loyCalc(orders, c, test = false) {
  const every = Math.max(2, Math.round(+c.every) || 8);
  const ph = (orders || []).find(o => o && o.phone)?.phone;
  if (ph && (c.staff || []).includes(ph)) return { earned: 0, used: 0, bal: 0, rewards: 0, stamps: 0, every, last: 0, staff: true };
  const seen = new Set(), days = new Set(); let earned = 0, used = 0, last = 0;
  [...(orders || [])].sort((a, b) => (a.ts || 0) - (b.ts || 0)).forEach(o => {
    if (!o || seen.has(o.id)) return; seen.add(o.id);
    if (!!o.test !== !!test || o.status === "void" || o.status === "open") return;
    if (c.from && (o.day || "") < c.from) return;
    if (o.discount && o.discount.by === "loyalty") { used++; return; }
    if (AGG.includes(o.type) || +o.total < +c.min) return;
    /* the test mode (training) does not keep «one a day», so a reward can be reached in one session */
    if (c.perDay && !test) { if (days.has(o.day)) return; days.add(o.day); }
    earned++; last = Math.max(last, o.ts || 0);
  });
  const bal = Math.max(0, earned - used * every);
  return { earned, used, bal, rewards: Math.floor(bal / every), stamps: bal % every, every, last };
}
/* what one reward is worth in riyals: the fixed amount, or for a percentage the share of the customer's average order */
export const loyRewardValue = (c, avg) => c.kind === "pct" ? Math.round((+avg || 0) * (+c.value || 0)) / 100 : +c.value || 0;
