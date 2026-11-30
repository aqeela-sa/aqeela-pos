/* ---------- التدفق النقدي المتوقع (المحاسبة ← «التدفق المتوقع») ----------
   Runs inside the accounting page (same globals as the main script). Nothing here posts to the books: it looks ahead.
   Day by day over the coming 30 / 60 / 90 days, starting from the cash and bank expected today (the daily reconciliation):
     + walk-in sales: for each weekday, the average of that weekday over the last four weeks (a Thursday is not a Sunday);
       cash into the drawer the same day, cards into the bank after the card delay of the settings;
     + delivery apps: what they still owe, on each day's own due date (by contract), and the coming app sales, net of their
       cut, on the date their contract pays them;
     − purchases: the daily average of the last 28 days' invoices, without partner drawings, salaries, VAT, equipment,
       rent and other one-off fees (those come through the planned items), cash or bank as they were paid;
     − salaries: the active staff's monthly salaries on the 1st of each month, as the payroll is paid;
     ± planned items typed here by the owner (rent, a licence, equipment, a partner drawing, an expected deposit…).
   settings.cfPlan = [{id, date, amount, desc, acc:"cash"|"bank", dir:"out"|"in"}], settings.cfMin = the lowest balance wanted. */

const CF_SKIP = /مسحوب|رواتب|ضريب|معدات|أجهزة|إيجار|ايجار|إقام|اقام|رخص|تأمين|تامين|سكن/;
const cfMin = () => has(S.settings.cfMin) ? n(S.settings.cfMin) : 1000;
const cfPlan = () => (S.settings.cfPlan || []).filter(x => x && x.date && n(x.amount) > 0);
const cfWd = d => new Date(d + "T12:00:00").getDay();

/* the averages the forecast stands on, from the recorded history */
function cfBasis(){
  const t = today(), d28 = addDays(t, -28), sales = [...S.sales.entries()].filter(([d]) => d >= d28 && d <= t).map(([d, s]) => ({d, cash:n(s.cash), card:n(s.mada) + n(s.visa) + n(s.transfer), del:n(s.delivery)}));
  const all = {cash:0, card:0, del:0}; sales.forEach(x => { all.cash += x.cash; all.card += x.card; all.del += x.del; });
  const k = Math.max(1, sales.length), avg = {cash:all.cash / k, card:all.card / k, del:all.del / k}, byWd = new Map();
  for (let w = 0; w < 7; w++){ const L = sales.filter(x => cfWd(x.d) === w); byWd.set(w, L.length ? {cash:sumBy(L, x => x.cash) / L.length, card:sumBy(L, x => x.card) / L.length, del:sumBy(L, x => x.del) / L.length, n:L.length} : {...avg, n:0}); }
  /* purchases: what the last 28 days' everyday invoices took out of the drawer and the bank, per day */
  const rec = new Set(); cfRecGroups().forEach(R => R.ids.forEach(id => rec.add(id)));
  const inv = (S.invoices || []).filter(x => !x.deleted && x.status !== "غير مدفوعة" && x.date >= d28 && x.date <= t && !CF_SKIP.test(String(x.category || "")) && !rec.has(x.id));
  const isBank = x => /مدى|بطاق|تحويل|بنك/.test(String(x.payMethod || x.pay || ""));
  const days = Math.max(1, Math.min(28, daysBetween(S.settings.startDate && S.settings.startDate > d28 ? S.settings.startDate : d28, t)));
  const buyCash = sumBy(inv.filter(x => !isBank(x)), x => invTotal(x)) / days, buyBank = sumBy(inv.filter(isBank), x => invTotal(x)) / days;
  /* salaries: the active staff, paid on the 1st, from the bank or in cash as each is usually paid */
  const staff = (S.staff || []).filter(x => x.active !== false && !x.deleted && !(x.leave && x.leave < t));
  const salBank = sumBy(staff.filter(x => /تحويل|بنك/.test(String(x.payDefault || ""))), x => n(x.salary)), salCash = sumBy(staff, x => n(x.salary)) - salBank;
  /* the apps' cut, from what they actually kept over the last 30 days; else 30% */
  let fee = 0.3, plat = null;
  if (S.platforms && S.pos && S.pos.ready && typeof pfLedger === "function"){
    const P = S.platforms.map(p => ({p, L:pfLedger(p)})), d30 = addDays(t, -29);
    const rec = P.map(x => ({p:x.p, L:x.L, s:sumBy(x.L.days.filter(y => y.date >= d30), y => y.sales), f:sumBy(x.L.days.filter(y => y.date >= d30), y => y.fees)}));
    const S0 = sumBy(rec, x => x.s); if (S0 > 0){ fee = sumBy(rec, x => x.f) / S0; plat = rec.map(x => ({p:x.p, L:x.L, share:x.s / S0})); }
    else plat = rec.map(x => ({p:x.p, L:x.L, share:1 / Math.max(1, rec.length)}));
  }
  return {byWd, avg, buyCash, buyBank, salCash, salBank, staff, staffN:staff.length, fee, plat, nDays:sales.length};
}

/* what is still to pay for a month's salaries on the 1st after it. With a payroll for that month: each line's net (after absences,
   deductions and the advance taken back) less what was already paid on it. Without one: each active employee's salary less the
   advances still open (they come off the salary), the first time only; later months are the full salaries. Each part goes out the
   way that employee is paid (bank transfer or cash). */
const cfBankPay = x => /تحويل|بنك/.test(String(x || ""));
function cfSalaryDue(B, ym, first){
  const P = typeof prDoc === "function" ? prDoc(ym) : null; let c = 0, b = 0, paid = 0;
  if (P && (P.lines || []).length){
    for (const l of P.lines){ const k = prCalc(l), st = (S.staff || []).find(x => x.id === l.staffId), left = Math.max(0, k.remain); paid += k.paid + n(l.advance);
      if (cfBankPay(st && st.payDefault)) b += left; else c += left; }
    return {c:r2(c), b:r2(b), paid:r2(paid), src:"payroll"}; }
  for (const x of B.staff){ const adv = first && typeof advBalance === "function" ? Math.min(n(x.salary), Math.max(0, advBalance(x.id))) : 0, left = Math.max(0, n(x.salary) - adv); paid += adv;
    if (cfBankPay(x.payDefault)) b += left; else c += left; }
  /* salaries already paid as invoices (category «رواتب…») since the month began: off the cash or bank part they were paid from */
  if (first){ const L = (S.invoices || []).filter(v => !v.deleted && v.status !== "غير مدفوعة" && /رواتب|أجور|اجور/.test(String(v.category || "")) && v.date >= ym + "-01" && v.date <= today());
    for (const v of L){ const a = invTotal(v); paid += a; if (cfBankPay(v.payMethod || v.pay)){ const k = Math.min(b, a); b -= k; c = Math.max(0, c - (a - k)); } else { const k = Math.min(c, a); c -= k; b = Math.max(0, b - (a - k)); } } }
  return {c:r2(c), b:r2(b), paid:r2(paid), src:"staff"};
}

/* ---------- automatic planned items: what the books already know is coming ----------
   1) prepaid costs (rent, a licence, a subscription…) spread in the accounting schedules: renewed the day after the period ends,
      for the same amount (the monthly share × the months);
   2) the employees' documents that cost money to renew (iqama, health certificate, medical insurance): on their expiry date, at the
      renewal cost set here (settings.cfFees);
   3) payments that repeat (rent, subscriptions, iqamas, licences, insurance… on invoices): the next one after the usual gap
      (monthly, every three or six months, yearly), for the last amount.
   Each has a key; the owner can change one (it becomes a planned item of his) or hide it (settings.cfHide). */
const CF_DOCS = [["iqama", "تجديد إقامة", "iqamaExp"], ["health", "تجديد شهادة صحية", "healthExp"], ["ins", "تجديد تأمين طبي", "insExp"]];
const cfFees = () => S.settings.cfFees || {};
const cfHidden = () => new Set(S.settings.cfHide || []);
function cfAuto(start, end){
  const out = [], C = typeof accCfg === "function" ? accCfg() : {schedules:[], catMap:{}}, isBank = x => /مدى|بطاق|تحويل|بنك/.test(String(x || ""));
  const mon = (a, b) => { const [y1, m1] = a.split("-").map(Number), [y2, m2] = b.split("-").map(Number); return (y2 - y1) * 12 + (m2 - m1) + 1; };
  /* 1) prepaid schedules */
  const schedAcc = new Set();
  C.schedules.forEach((sc, i) => { if (!/^130/.test(sc.counter || "") || !sc.start || !sc.end || !(n(sc.monthly) > 0)) return; schedAcc.add(sc.expense);
    const d = addDays(sc.end, 1); if (d < start || d > end) return;
    out.push({key:`sch:${i}:${sc.end}`, date:d, amount:r2(n(sc.monthly) * mon(sc.start, sc.end)), desc:`تجديد ${sc.name}`, acc:"bank", dir:"out", auto:true, src:"مدفوع مقدماً في الإعداد المحاسبي"}); });
  /* 2) employee documents */
  const F = cfFees();
  for (const st of (S.staff || []).filter(x => x.active !== false && !x.deleted)) for (const [k, label, f] of CF_DOCS){
    const exp = st[f] || (st.docx && st.docx[k] && st.docx[k].exp) || ""; if (!exp) continue;
    const d = exp < start ? start : exp; if (d > end) continue;
    out.push({key:`doc:${st.id}:${k}:${exp}`, date:d, amount:r2(n(F[k])), desc:`${label}: ${st.name}`, acc:"bank", dir:"out", auto:true, src: exp < start ? `منتهية منذ ${dmy(exp)}` : "تاريخ انتهاء المستند", fee:k}); }
  /* 3) payments that repeat on invoices */
  for (const [k, R] of cfRecGroups()){ const last = R.L[R.L.length - 1]; let d = addDays(last.date, R.P[2]);
    while (d < start) d = addDays(d, R.P[2]);
    for (; d <= end; d = addDays(d, R.P[2])) out.push({key:`rec:${k}:${d.slice(0, 7)}`, date:d, amount:r2(invTotal(last)), desc:`${last.category}${last.supplier ? " — " + last.supplier : ""}`, acc: isBank(last.payMethod || last.pay) ? "bank" : "cash", dir:"out", auto:true, src:`متكرر (${R.P[3]}) من الفواتير`}); }
  const H = cfHidden(); return out.filter(x => !H.has(x.key)).sort((a, b) => a.date < b.date ? -1 : 1);
}

/* invoices that repeat at a steady gap (same supplier and category: rent, subscriptions, bills, iqamas…). Those groups come
   through the automatic items, so they stay out of the daily purchases average (no double count). */
function cfRecGroups(){
  const t = today(), C = typeof accCfg === "function" ? accCfg() : {schedules:[], catMap:{}}, schedAcc = new Set(C.schedules.filter(sc => /^130/.test(sc.counter || "") && sc.end).map(sc => sc.expense)), G = new Map(), out = new Map();
  for (const v of (S.invoices || [])){ if (v.deleted || v.status === "غير مدفوعة" || v.date < addDays(t, -400) || /مسحوب|رواتب|ضريب/.test(String(v.category || ""))) continue;
    if (!/إيجار|ايجار|اشتراك|إقام|اقام|رخص|تأمين|تامين|سكن|كهرباء|إنترنت|انترنت|اتصالات|جوال/.test(String(v.category || "")) || schedAcc.has(C.catMap[v.category])) continue;
    const k = supKey(v.supplier || "") + "|" + v.category; (G.get(k) || G.set(k, []).get(k)).push(v); }
  for (const [k, L] of G){ if (L.length < 2) continue; L.sort((a, b) => a.date < b.date ? -1 : 1);
    const gaps = L.slice(1).map((v, i) => daysBetween(L[i].date, v.date) - 1).sort((a, b) => a - b), g = gaps[Math.floor(gaps.length / 2)];
    const P = [[25, 35, 30, "شهري"], [80, 100, 91, "كل 3 أشهر"], [170, 200, 182, "كل 6 أشهر"], [330, 400, 365, "سنوي"]].find(x => g >= x[0] && g <= x[1]);
    if (P) out.set(k, {L, P, ids:new Set(L.map(v => v.id))}); }
  return out;
}

/* the forecast, day by day */
function cfRun(H){
  const t = today(), L = ledger(), r0 = [...L].reverse().find(r => r.date <= t);
  if (!r0) return null;
  const B = cfBasis(), delay = Math.max(0, parseInt(S.settings.delayDays) || 0);
  const lastSale = [...S.sales.keys()].filter(d => d <= t).sort().pop() || addDays(t, -1);
  const start = addDays(t, 1), end = addDays(t, H), days = new Map();
  const D = d => { if (!days.has(d)) days.set(d, {d, cash:0, card:0, app:0, buyC:0, buyB:0, salC:0, salB:0, planC:0, planB:0, notes:[]}); return days.get(d); };
  for (let d = start; d <= end; d = addDays(d, 1)) D(d);
  /* sales from the first day not recorded yet (today's are typed tomorrow) to the end */
  const lastApp = B.plat ? B.plat.reduce((m, x) => { const L = x.L.days; return L.length && L[L.length - 1].date > m ? L[L.length - 1].date : m; }, lastSale) : lastSale;
  for (let d = addDays(lastSale, 1); d <= end; d = addDays(d, 1)){ const w = B.byWd.get(cfWd(d));
    const cd = d < start ? start : d; D(cd).cash += w.cash;
    const kd = addDays(d, delay); if (kd >= start && kd <= end) D(kd).card += w.card;
    /* the coming app sales, net of their cut, paid on their contract's date */
    if (w.del > 0 && d > lastApp){
      if (B.plat && B.plat.length) for (const x of B.plat){ const c = typeof pfContract === "function" ? pfContract(x.p, d) : null, due = c ? pfDue(c, d) : addDays(d, 15);
        const dd = due < start ? start : due; if (dd <= end) D(dd).app += w.del * x.share * (1 - B.fee); }
      else { const dd = addDays(d, 15); if (dd <= end) D(dd).app += w.del * (1 - B.fee); } } }
  /* what the apps still owe for days already sold, on each day's due date (late ones tomorrow) */
  let owed = 0;
  if (B.plat){ for (const x of B.plat) for (const y of x.L.days) if (y.left > 0.009){ const dd = y.due < start ? start : y.due; owed += y.left; if (dd <= end) D(dd).app += y.left; } }
  else { const ar = appReceivable(); if (ar.left > 0.009){ owed = ar.left; const dd = ar.next && ar.next >= start ? ar.next : start; if (dd <= end) D(dd).app += ar.left; } }
  /* purchases every day, salaries on the 1st, planned items on their day */
  let firstPay = true; const sal = [];
  for (let d = start; d <= end; d = addDays(d, 1)){ const x = D(d); x.buyC = B.buyCash; x.buyB = B.buyBank;
    if (d.slice(8) === "01"){ const ym = addDays(d, -1).slice(0, 7), q = cfSalaryDue(B, ym, firstPay); firstPay = false; x.salC = q.c; x.salB = q.b; sal.push({d, ym, ...q});
      if (q.c + q.b > 0) x.notes.push(q.paid > 0 ? "باقي الرواتب" : "الرواتب"); } }
  /* a payroll already due (an earlier month, approved and not fully paid) goes out tomorrow */
  if (typeof S.payroll !== "undefined") for (const P of S.payroll || []) if (prApproved(P) && P.id < addDays(start, -1).slice(0, 7) && !sal.some(z => z.ym === P.id)){
    const q = cfSalaryDue(B, P.id, false); if (q.c + q.b > 0.009){ const x = D(start); x.salC += q.c; x.salB += q.b; x.notes.push(`رواتب ${ymLabel(P.id)} المتبقية`); sal.push({d:start, ym:P.id, ...q}); } }
  const auto = cfAuto(start, end);
  for (const p of [...cfPlan(), ...auto]) if (p.date >= start && p.date <= end && n(p.amount) > 0){ const x = D(p.date), v = n(p.amount) * (p.dir === "in" ? -1 : 1);
    if (p.acc === "bank") x.planB += v; else x.planC += v; x.notes.push(p.desc || "بند مخطط"); }
  /* running balances */
  let c = r0.ac != null ? r0.ac : r0.cashExp, b = r0.ab != null ? r0.ab : r0.bankExp; const c0 = c, b0 = b, out = [];
  for (const x of [...days.values()].sort((p, q) => p.d < q.d ? -1 : 1)){
    c = c + x.cash - x.buyC - x.salC - x.planC; b = b + x.card + x.app - x.buyB - x.salB - x.planB;
    out.push({...x, c:r2(c), b:r2(b), tot:r2(c + b)}); }
  return {B, rows:out, c0:r2(c0), b0:r2(b0), r0, owed:r2(owed), lastSale, sal, auto};
}

function cfChart(F){
  const W = 900, Hh = 200, P = 34, R = F.rows, v = [F.c0 + F.b0, ...R.map(r => r.tot)], mn = Math.min(0, cfMin(), ...v), mx = Math.max(...v, cfMin() + 1), sp = mx - mn || 1;
  const X = i => P + i / Math.max(1, v.length - 1) * (W - 2 * P), Y = y => Hh - 22 - (y - mn) / sp * (Hh - 44);
  const pts = v.map((y, i) => `${X(i).toFixed(1)},${Y(y).toFixed(1)}`).join(" "), lo = v.indexOf(Math.min(...v));
  const ticks = R.map((r, i) => r.d.slice(8) === "01" || i === 0 ? `<text x="${X(i + 1)}" y="${Hh - 4}" font-size="11" text-anchor="middle" fill="#71717A">${dmy(r.d).slice(0, 5)}</text>` : "").join("");
  return `<svg viewBox="0 0 ${W} ${Hh}" style="width:100%;height:auto;direction:ltr" role="img" aria-label="الرصيد المتوقع">
    <line x1="${P}" x2="${W - P}" y1="${Y(cfMin())}" y2="${Y(cfMin())}" stroke="#C77700" stroke-dasharray="5 5" stroke-width="1.2"/>
    <text x="${W - P}" y="${Y(cfMin()) - 5}" font-size="11" text-anchor="end" fill="#C77700">الحد الأدنى ${fmt(cfMin())}</text>
    ${mn < 0 ? `<line x1="${P}" x2="${W - P}" y1="${Y(0)}" y2="${Y(0)}" stroke="#C62828" stroke-width="1"/>` : ""}
    <polyline points="${pts}" fill="none" stroke="#1F4E9E" stroke-width="2.4" stroke-linejoin="round"/>
    <circle cx="${X(lo)}" cy="${Y(v[lo])}" r="4.5" fill="${v[lo] < cfMin() ? "#C62828" : "#1F4E9E"}"/>
    <text x="${Math.min(W - P - 40, Math.max(P + 40, X(lo)))}" y="${Y(v[lo]) > Hh / 2 ? Y(v[lo]) - 10 : Y(v[lo]) + 20}" font-size="12" font-weight="700" text-anchor="middle" fill="${v[lo] < cfMin() ? "#C62828" : "#1F4E9E"}" stroke="#fff" stroke-width="4" paint-order="stroke" data-noi18n>${fmt(v[lo])}</text>${ticks}</svg>`;
}

function renderCashFc(el){
  if (!S.settings.startDate){ el.innerHTML = `<div class="empty card">حدّد تاريخ بداية البرنامج في الإعدادات أولاً.</div>`; return; }
  const H = +(S.cfH || 30), F = cfRun(H);
  if (!F){ el.innerHTML = `<div class="empty card">لا توجد بيانات كافية بعد.</div>`; return; }
  const R = F.rows, B = F.B, sum = k => r2(sumBy(R, r => r[k])), endR = R[R.length - 1], low = R.reduce((m, r) => r.tot < m.tot ? r : m, {d:today(), tot:r2(F.c0 + F.b0), notes:[]});
  const lowC = R.reduce((m, r) => r.c < m.c ? r : m, R[0]);
  const inT = sum("cash") + sum("card") + sum("app"), outT = sum("buyC") + sum("buyB") + sum("salC") + sum("salB") + sumBy(R, r => Math.max(0, r.planC) + Math.max(0, r.planB)), planIn = -sumBy(R, r => Math.min(0, r.planC) + Math.min(0, r.planB));
  /* by week */
  const W = []; R.forEach((r, i) => { if (i % 7 === 0) W.push({from:r.d, open: i ? R[i - 1].tot : F.c0 + F.b0, rows:[]}); W[W.length - 1].rows.push(r); });
  const ws = k => w => r2(sumBy(w.rows, r => r[k]));
  const plan = [...cfPlan().filter(p => p.date >= today()), ...F.auto].sort((a, b) => a.date < b.date ? -1 : 1), noFee = F.auto.filter(p => p.fee && !(n(p.amount) > 0));
  el.innerHTML = `<div class="actions" style="justify-content:space-between;flex-wrap:wrap;margin-bottom:12px"><div class="seg">${[30, 60, 90].map(h => `<button type="button" data-cfh="${h}" class="${H === h ? "on" : ""}">${h} يوماً</button>`).join("")}</div>
      <span class="small muted">من <span class="num">${dmy(R[0].d)}</span> إلى <span class="num">${dmy(endR.d)}</span>${S.isOwner ? ` · الحد الأدنى المطلوب <b class="num">${fmt(cfMin())}</b> <a href="#" id="cf_min">تعديل</a>` : ""}</span></div>
    ${low.tot < cfMin() ? `<div class="note bad" style="margin-bottom:12px"><b>تنبيه سيولة:</b> يتوقع أن ينزل الرصيد (الخزنة + البنك) إلى <b class="num">${fmt(low.tot)}</b> يوم <b class="num">${dmy(low.d)}</b>${low.notes.length ? ` (${esc(low.notes.join("، "))})` : ""}، تحت الحد الأدنى <span class="num">${fmt(cfMin())}</span>. فكّر في تأجيل بند مخطط، أو تقليل الشراء، أو إيداع من الشركاء قبل هذا التاريخ.</div>`
      : `<div class="note" style="margin-bottom:12px">السيولة كافية طوال الفترة: أقل رصيد متوقع <b class="num">${fmt(low.tot)}</b> يوم <span class="num">${dmy(low.d)}</span>.</div>`}
    <div class="grid g4" style="margin-bottom:14px">
      <div class="kpi"><span class="l">الرصيد الآن (متوقع)</span><span class="v num">${fmt(F.c0 + F.b0)}</span><span class="small muted">خزنة ${fmt(F.c0)} · بنك ${fmt(F.b0)}</span></div>
      <div class="kpi ${low.tot < cfMin() ? "warn" : ""}"><span class="l">أقل رصيد متوقع</span><span class="v num">${fmt(low.tot)}</span><span class="small muted">يوم ${dmy(low.d)}</span></div>
      <div class="kpi dark"><span class="l">الرصيد بعد ${H} يوماً</span><span class="v num">${fmt(endR.tot)}</span><span class="small muted">خزنة ${fmt(endR.c)} · بنك ${fmt(endR.b)}</span></div>
      <div class="kpi"><span class="l">مستحقات التطبيقات</span><span class="v num">${fmt(F.owed)}</span><span class="small muted">تدخل في مواعيدها حسب العقد</span></div></div>
    <div class="card" style="margin-bottom:14px"><h3 style="margin:0 0 6px;font-size:15px">الرصيد المتوقع (الخزنة + البنك) يوماً بيوم</h3>${cfChart(F)}</div>
    <div class="card tw" style="margin-bottom:14px"><table><thead><tr><th>الأسبوع</th><th class="n">أول الأسبوع</th><th class="n">+ مبيعات كاش</th><th class="n">+ مدى وفيزا</th><th class="n">+ التطبيقات</th><th class="n">− المشتريات</th><th class="n">− الرواتب</th><th class="n">± بنود مخططة</th><th class="n">آخر الأسبوع</th><th class="n">منها خزنة</th><th class="n">منها بنك</th></tr></thead><tbody>
      ${W.map(w => { const e = w.rows[w.rows.length - 1], pl = r2(sumBy(w.rows, r => r.planC + r.planB));
        return `<tr><td class="num">${dmy(w.from).slice(0, 5)} – ${dmy(e.d).slice(0, 5)}${w.rows.some(r => r.notes.length) ? `<br><small class="muted">${esc([...new Set(w.rows.flatMap(r => r.notes))].join("، "))}</small>` : ""}</td>
          <td class="n num">${fmt(w.open)}</td><td class="n num">${fmt(ws("cash")(w))}</td><td class="n num">${fmt(ws("card")(w))}</td><td class="n num">${fmt(ws("app")(w))}</td>
          <td class="n num">−${fmt(r2(ws("buyC")(w) + ws("buyB")(w)))}</td><td class="n num">${ws("salC")(w) + ws("salB")(w) ? "−" + fmt(r2(ws("salC")(w) + ws("salB")(w))) : "—"}</td>
          <td class="n num">${pl ? (pl > 0 ? "−" : "+") + fmt(Math.abs(pl)) : "—"}</td>
          <td class="n"><b class="num" style="color:${e.tot < cfMin() ? "var(--bad,#C62828)" : "inherit"}">${fmt(e.tot)}</b></td><td class="n num" style="color:${e.c < 0 ? "var(--bad,#C62828)" : "inherit"}">${fmt(e.c)}</td><td class="n num" style="color:${e.b < 0 ? "var(--bad,#C62828)" : "inherit"}">${fmt(e.b)}</td></tr>`; }).join("")}</tbody>
      <tfoot><tr><td><b>الفترة</b></td><td class="n num">${fmt(F.c0 + F.b0)}</td><td class="n num">${fmt(sum("cash"))}</td><td class="n num">${fmt(sum("card"))}</td><td class="n num">${fmt(sum("app"))}</td><td class="n num">−${fmt(r2(sum("buyC") + sum("buyB")))}</td><td class="n num">${sum("salC") + sum("salB") ? "−" + fmt(r2(sum("salC") + sum("salB"))) : "—"}</td><td class="n num">${fmt(r2(-sumBy(R, r => r.planC + r.planB)))}</td><td class="n"><b class="num">${fmt(endR.tot)}</b></td><td class="n num">${fmt(endR.c)}</td><td class="n num">${fmt(endR.b)}</td></tr></tfoot></table></div>
    ${lowC.c < 0 ? `<div class="note warn" style="margin-bottom:12px">الخزنة وحدها تنزل تحت الصفر يوم <b class="num">${dmy(lowC.d)}</b> (<span class="num">${fmt(lowC.c)}</span>) بينما البنك يكفي: خطّط سحباً من البنك للخزنة قبله.</div>` : ""}
    <div class="grid g2">
      <div class="card"><div class="actions" style="justify-content:space-between;margin-bottom:6px"><h3 style="margin:0;font-size:15px">بنود مخططة</h3>${S.isOwner ? `<button class="btn sm" type="button" id="cf_add">+ بند</button>` : ""}</div>
        <p class="small muted" style="margin:0 0 8px">ما لا يتكرر يومياً. «تلقائي» = يعرفه البرنامج من الإعداد المحاسبي ومستندات الموظفين والفواتير المتكررة؛ اضغطه لتعديله أو إخفائه. وأضف أنت ما لا يعرفه: مسحوبات شريك، معدات، إيداع متوقع…</p>
        ${noFee.length ? `<div class="note warn" style="margin-bottom:8px">${noFee.length} مستند موظف يحتاج تجديداً في الفترة بلا تكلفة محددة، فلا يُحسب.${S.isOwner ? ` <a href="#" id="cf_fees">حدّد تكلفة التجديد</a>` : ""}</div>` : S.isOwner ? `<p class="small" style="margin:0 0 8px"><a href="#" id="cf_fees">تكلفة تجديد مستندات الموظفين</a></p>` : ""}
        <div class="tw"><table><tbody>${plan.map(p => `<tr class="${S.isOwner ? "click" : ""}" ${p.auto ? `data-cfa="${esc(p.key)}"` : `data-cfp="${esc(p.id || "")}"`}><td class="num">${dmy(p.date)}</td>
          <td>${esc(p.desc || "")}${p.auto ? ` <span style="display:inline-block;font-size:11px;font-weight:700;color:#1F4E9E;background:#EAF0FB;border-radius:6px;padding:1px 7px;margin-inline-start:4px">تلقائي</span><br><small class="muted">${esc(p.src || "")}</small>` : ""}</td><td class="small muted">${p.acc === "bank" ? "بنك" : "خزنة"}</td>
          <td class="n">${p.auto && !(n(p.amount) > 0) ? `<span class="muted small">بلا مبلغ</span>` : `<b class="num" style="color:${p.dir === "in" ? "#1B7A57" : "inherit"}">${p.dir === "in" ? "+" : "−"}${fmt(p.amount)}</b>`}</td></tr>`).join("") || `<tr><td class="empty">لا بنود مخططة.</td></tr>`}</tbody></table></div></div>
      <div class="card"><h3 style="margin:0 0 8px;font-size:15px">على ماذا بُني التوقع</h3><ul class="small" style="margin:0;padding-inline-start:18px;line-height:1.9">
        <li>المبيعات: متوسط كل يوم من أيام الأسبوع في آخر 4 أسابيع (${B.nDays} يوماً مسجّلاً) — مثل يوم الخميس: كاش <b class="num">${fmt(B.byWd.get(4).cash)}</b>، شبكة <b class="num">${fmt(B.byWd.get(4).card)}</b>، تطبيقات <b class="num">${fmt(B.byWd.get(4).del)}</b>.</li>
        <li>مبيعات الشبكة تدخل البنك بعد ${Math.max(0, parseInt(S.settings.delayDays) || 0)} يوم؛ التطبيقات بعد خصم حصتها (<b class="num">${pct(B.fee)}</b> فعلياً) في موعد تحويل عقدها.</li>
        <li>المشتريات: متوسط يومي <b class="num">${fmt(B.buyCash)}</b> كاش و<b class="num">${fmt(B.buyBank)}</b> بنك من فواتير آخر 28 يوماً (بدون المسحوبات والرواتب والمعدات والإيجار والرسوم، والمدفوعات المتكررة التي تظهر بنوداً تلقائية).</li>
        <li>الرواتب (${B.staffN} موظف، <b class="num">${fmt(B.salCash + B.salBank)}</b> شهرياً) يوم 1 من كل شهر، بعد خصم ما دُفع منها:${F.sal.map(z => `<br>· ${ymLabel(z.ym)}: المتبقي <b class="num">${fmt(z.c + z.b)}</b>${z.paid > 0 ? ` (دُفع منها أو سُلّف <span class="num">${fmt(z.paid)}</span>)` : ""}${z.src === "payroll" ? " حسب مسير الرواتب" : " حسب رواتب الموظفين والسُلف المفتوحة"}`).join("")}</li>
        <li>نقطة البداية: الرصيد المتوقع اليوم في المطابقة اليومية؛ آخر مبيعات مسجّلة <span class="num">${dmy(F.lastSale)}</span>.</li></ul></div></div>`;
  el.querySelectorAll("[data-cfh]").forEach(b => b.onclick = () => { S.cfH = +b.dataset.cfh; renderCashFc(el); });
  if ($("#cf_min")) $("#cf_min").onclick = e => { e.preventDefault(); cfMinEdit(); };
  if ($("#cf_add")) $("#cf_add").onclick = () => cfPlanEdit();
  if (S.isOwner) el.querySelectorAll("[data-cfp]").forEach(tr => tr.onclick = () => cfPlanEdit(tr.dataset.cfp));
  if (S.isOwner) el.querySelectorAll("[data-cfa]").forEach(tr => tr.onclick = () => cfAutoEdit(F.auto.find(p => p.key === tr.dataset.cfa)));
  if ($("#cf_fees")) $("#cf_fees").onclick = e => { e.preventDefault(); cfFeesEdit(); };
}

async function cfSaveSettings(patch, msg){ const base = {...S.settings}; delete base.id; return write(() => setSettingsDoc({...base, ...patch, ...stamp()}), msg); }
function cfMinEdit(){
  $("#sheet").innerHTML = `<form class="entry" id="fcfm"><h3 style="margin:0">الحد الأدنى للسيولة</h3>
    <div class="f"><label for="cfm_v">أقل رصيد تريده (الخزنة + البنك)</label><input id="cfm_v" type="number" min="0" step="100" value="${cfMin()}"></div>
    <p class="small muted" style="margin:0">ينبّهك البرنامج إذا توقّع أن ينزل الرصيد تحته.</p>
    <div class="actions"><button class="btn" type="submit">حفظ</button><button class="btn ghost" type="button" id="cfm_x">إغلاق</button></div></form>`;
  $("#modal").classList.add("open"); $("#cfm_x").onclick = closeModal;
  $("#fcfm").onsubmit = async e => { e.preventDefault(); if (await cfSaveSettings({cfMin: Math.max(0, n($("#cfm_v").value))}, "تم الحفظ")) closeModal(); };
}
function cfPlanEdit(id){
  const all = S.settings.cfPlan || [], x = id ? all.find(p => p.id === id) : null;
  $("#sheet").innerHTML = `<form class="entry" id="fcfp"><h3 style="margin:0">${x ? "تعديل بند مخطط" : "بند مخطط"}</h3>
    <div class="grid g2"><div class="f"><label for="cfp_d">التاريخ</label><input id="cfp_d" type="date" required min="${today()}" value="${x ? x.date : addDays(today(), 7)}"></div>
      <div class="f"><label for="cfp_a">المبلغ</label><input id="cfp_a" type="number" min="0" step="0.01" required inputmode="decimal" value="${x ? x.amount : ""}"></div>
      <div class="f wide"><label for="cfp_s">البيان</label><input id="cfp_s" required value="${esc(x ? x.desc || "" : "")}" placeholder="مثال: إيجار الموقع، تجديد رخصة، مسحوبات شريك"></div>
      <div class="f"><label for="cfp_dir">النوع</label><select id="cfp_dir"><option value="out" ${!x || x.dir !== "in" ? "selected" : ""}>صرف</option><option value="in" ${x && x.dir === "in" ? "selected" : ""}>إيداع / دخل</option></select></div>
      <div class="f"><label for="cfp_acc">من / إلى</label><select id="cfp_acc"><option value="bank" ${!x || x.acc !== "cash" ? "selected" : ""}>البنك</option><option value="cash" ${x && x.acc === "cash" ? "selected" : ""}>الخزنة</option></select></div></div>
    <p class="small muted" style="margin:0">للتخطيط فقط: لا يُسجَّل في الحسابات. عند الدفع الفعلي سجّله فاتورة كالمعتاد واحذف البند.</p>
    <div class="actions"><button class="btn" type="submit">حفظ</button><button class="btn ghost" type="button" id="cfp_x">إغلاق</button>${x ? `<button class="btn danger sm" type="button" id="cfp_del">حذف</button>` : ""}</div></form>`;
  $("#modal").classList.add("open"); $("#cfp_x").onclick = closeModal;
  if ($("#cfp_del")) $("#cfp_del").onclick = async () => { if (await cfSaveSettings({cfPlan: all.filter(p => p.id !== id)}, "حُذف البند")) closeModal(); };
  $("#fcfp").onsubmit = async e => { e.preventDefault();
    const it = {id: x ? x.id : Math.random().toString(36).slice(2, 10), date:$("#cfp_d").value, amount:r2($("#cfp_a").value), desc:$("#cfp_s").value.trim(), dir:$("#cfp_dir").value, acc:$("#cfp_acc").value};
    if (!(it.amount > 0)){ toast("أدخل المبلغ"); return; }
    if (await cfSaveSettings({cfPlan: x ? all.map(p => p.id === x.id ? it : p) : [...all, it]}, "تم حفظ البند")) closeModal(); };
}

/* an automatic item: change it (it becomes the owner's own planned item, and the automatic one is hidden) or hide it */
function cfAutoEdit(p){
  if (!p) return;
  $("#sheet").innerHTML = `<form class="entry" id="fcfa"><h3 style="margin:0">بند تلقائي</h3>
    <p class="small muted" style="margin:0"><b>${esc(p.desc)}</b> — ${esc(p.src || "")}. للتخطيط فقط، لا يُسجَّل في الحسابات.</p>
    <div class="grid g2"><div class="f"><label for="cfa_d">التاريخ المتوقع</label><input id="cfa_d" type="date" required value="${p.date}"></div>
      <div class="f"><label for="cfa_a">المبلغ المتوقع</label><input id="cfa_a" type="number" min="0" step="0.01" inputmode="decimal" value="${n(p.amount) || ""}"></div>
      <div class="f"><label for="cfa_acc">من</label><select id="cfa_acc"><option value="bank" ${p.acc !== "cash" ? "selected" : ""}>البنك</option><option value="cash" ${p.acc === "cash" ? "selected" : ""}>الخزنة</option></select></div></div>
    <div class="actions"><button class="btn" type="submit">حفظ كبند مخطط</button><button class="btn ghost" type="button" id="cfa_x">إغلاق</button><button class="btn danger sm" type="button" id="cfa_h">إخفاء من التوقع</button></div></form>`;
  $("#modal").classList.add("open"); $("#cfa_x").onclick = closeModal;
  const hide = [...new Set([...(S.settings.cfHide || []), p.key])];
  $("#cfa_h").onclick = async () => { if (await cfSaveSettings({cfHide: hide}, "أُخفي البند")) closeModal(); };
  $("#fcfa").onsubmit = async e => { e.preventDefault(); const a = r2($("#cfa_a").value); if (!(a > 0)){ toast("أدخل المبلغ"); return; }
    const it = {id: Math.random().toString(36).slice(2, 10), date:$("#cfa_d").value, amount:a, desc:p.desc, dir:"out", acc:$("#cfa_acc").value};
    if (await cfSaveSettings({cfPlan:[...(S.settings.cfPlan || []), it], cfHide: hide}, "تم الحفظ")) closeModal(); };
}
/* what renewing each employee document costs, per employee */
function cfFeesEdit(){
  const F = cfFees();
  $("#sheet").innerHTML = `<form class="entry" id="fcff"><h3 style="margin:0">تكلفة تجديد مستندات الموظفين</h3>
    <p class="small muted" style="margin:0">لكل موظف. تُستخدم في التدفق المتوقع عند تاريخ انتهاء كل مستند في ملف الموظف.</p>
    <div class="grid g2">${CF_DOCS.map(([k, l]) => `<div class="f"><label for="cff_${k}">${l.replace("تجديد ", "")}</label><input id="cff_${k}" type="number" min="0" step="1" inputmode="decimal" value="${n(F[k]) || ""}"></div>`).join("")}</div>
    <div class="actions"><button class="btn" type="submit">حفظ</button><button class="btn ghost" type="button" id="cff_x">إغلاق</button></div></form>`;
  $("#modal").classList.add("open"); $("#cff_x").onclick = closeModal;
  $("#fcff").onsubmit = async e => { e.preventDefault(); const v = {}; CF_DOCS.forEach(([k]) => v[k] = Math.max(0, n($("#cff_" + k).value)));
    if (await cfSaveSettings({cfFees: v}, "تم الحفظ")) closeModal(); };
}
