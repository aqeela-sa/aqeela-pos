/* ---------- FIXED ASSETS REGISTER (سجل الأصول الثابتة) ----------
   Each asset (the food truck, the grill, the fridges, the cashier devices…) with its cost, useful life and salvage value, and
   its depreciation worked out month by month (straight line, from the month it was bought, booked at each month end):
   · acquisition, by how the asset came in:
       «inv»     from an invoice already entered. An invoice in an equipment category (mapped to 1401) is already the asset;
                 one in an expense category is moved to the asset (Dr 1401 / Cr the category's account) for the asset's cost, and
                 that part stops counting as an expense in the dashboards (faCapOf).
       «open»    bought before the program started: at the start date Dr 1401 cost / Cr 1402 the depreciation already run /
                 Cr the partners' capital for the rest, unless the opening entry already holds it («booked»); depreciation then
                 continues over the life left.
       «partner» brought in by a partner: Dr 1401 / Cr that partner's capital.
   · depreciation: Dr 5401 / Cr 1402 each month end up to the end of the current month, as the monthly schedules do; stops the
     month the asset is disposed of.
   · disposal (sold, scrapped, lost): Dr 1402 what has run, Dr the safe or the bank what it fetched, Cr 1401 the cost; the gap is
     a gain (4201) or a loss (5502).
   The register replaces a hand-made depreciation line in «الاستحقاقات الشهرية»: the page says so when one is still there. */

const FA_CATS = [["عربة الطعام", 120], ["معدات المطبخ", 60], ["ثلاجات وتبريد", 60], ["أجهزة وكاشير", 36], ["أثاث وتجهيزات", 60], ["سيارات", 60], ["أخرى", 60]];
const FA_SRC = {inv:"من فاتورة مسجّلة", open:"قبل بداية البرنامج", partner:"قدّمه شريك"};
const FA_DISP = ["بيع", "تالف أو خارج الخدمة", "مفقود", "أخرى"];
const faYm = d => String(d || "").slice(0, 7);
const faMAdd = (s, k) => { const [y, m] = s.split("-").map(Number), t = y * 12 + m - 1 + k; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, "0")}`; };
const faMDiff = (a, b) => { const [y1, m1] = a.split("-").map(Number), [y2, m2] = b.split("-").map(Number); return (y2 * 12 + m2) - (y1 * 12 + m1); };
const faMEnd = ym => lastDayOf(+ym.slice(0, 4), +ym.slice(5, 7));
const faMName = ym => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const faEndCur = () => { const d = pd(today()); return lastDayOf(d.getFullYear(), d.getMonth() + 1); };
const faList = () => (S.assets || []).filter(x => !x.deleted);
/* an invoice's amount before recoverable VAT: what an asset bought on it can cost at most */
const faInvNet = x => { const t = invTotal(x), v = vatOn(x.date) && n(x.vat) > 0 ? n(x.vat) : 0; return r2(t - v); };
const faInv = id => id ? S.invoices.find(v => v.id === id) : null;

/* the whole schedule of one asset */
function faCalc(x){
  const sd = S.settings.startDate || "", cost = r2(Math.max(0, n(x.cost))), salv = r2(Math.min(cost, Math.max(0, n(x.salvage)))), base = r2(cost - salv);
  const life = Math.max(1, Math.round(n(x.life) || 60)), d0 = /^\d{4}-\d{2}-\d{2}$/.test(x.date || "") ? x.date : today();
  const pre = x.src === "open" && !!sd && d0 < sd;
  const first = pre ? faYm(sd) : faYm(d0), elapsed = pre ? Math.max(0, faMDiff(faYm(d0), first)) : 0;
  const acc0 = pre ? r2(Math.min(base, has(x.accum0) ? Math.max(0, n(x.accum0)) : base / life * Math.min(life, elapsed))) : 0;
  const rem = Math.max(0, life - elapsed), each = rem ? (base - acc0) / rem : 0;
  const stop = x.disposed && x.disposed.date ? faYm(x.disposed.date) : null, M = [];
  let run = 0;
  for (let k = 0; k < rem; k++){
    const ym = faMAdd(first, k); if (stop && ym >= stop) break;
    /* rounded on the running total, so the months add up to the cent (66.67 + 66.66 + 66.67 …) and the last closes the base */
    const amt = k === rem - 1 ? r2(base - acc0 - run) : r2(r2(each * (k + 1)) - run); run = r2(run + amt);
    if (amt > 0) M.push({ym, me: faMEnd(ym), amt});
  }
  return {cost, salv, base, life, pre, first, elapsed, acc0, rem, monthly: r2(each), M, endYm: rem ? faMAdd(first, rem - 1) : first};
}
/* depreciation run up to a date (the opening part counts from the start date) */
const faAccum = (C, d) => r2((C.pre && d >= (S.settings.startDate || "")) || !C.pre ? C.acc0 + sumBy(C.M.filter(m => m.me <= d), m => m.amt) : 0);
function faState(x, d){
  const C = faCalc(x), gone = x.disposed && x.disposed.date && x.disposed.date <= d, A = faAccum(C, d);
  return {C, A, nbv: gone ? 0 : r2(C.cost - A), gone, full: !gone && A >= C.base - 0.005};
}

/* the register's depreciation of one month (YYYY-MM), for the CFO figures and the month-end note */
const faMonthDep = ym => r2(sumBy(faList(), x => sumBy(faCalc(x).M.filter(m => m.ym === ym), m => m.amt)));
/* the part of an invoice (or its custody spend «inv_<id>») that went into an asset: not an expense in the dashboards */
function faCapOf(x){
  if (!x || !(S.assets || []).length) return 0;
  const id = String(x.id || "").replace(/^inv_/, ""), inv = faInv(id); if (!inv || isNonExpCat(inv.category)) return 0;
  const cost = sumBy(faList().filter(a => a.src === "inv" && a.invId === id), a => n(a.cost)); if (!cost) return 0;
  const net = faInvNet(inv), tot = invTotal(inv), part = Math.min(cost, net);
  return r2(net ? Math.min(tot, part * tot / net) : 0);
}

/* the asset entries for the journal (called from accJournal) */
function faJournal(add){
  const sd = S.settings.startDate || "", endCur = faEndCur(), P = accCfg().partners, sh = sumBy(P, p => n(p.share));
  const capital = v => P.length ? P.map((p, i) => ({acc:`3101-${i + 1}`, cr: sh ? v * n(p.share) / sh : v / P.length})) : [{acc:"3101-1", cr:v}];
  for (const x of faList()){
    const C = faCalc(x), nm_ = x.name || "أصل";
    if (x.src === "inv"){ const inv = faInv(x.invId);
      if (inv && !inv.deleted && !isNonExpCat(inv.category)){ const a = r2(Math.min(C.cost, faInvNet(inv)));
        add(inv.date, "assets", x.id, `رسملة ${nm_} (من فاتورة ${inv.supplier || ""})`, [{acc:"1401", dr:a}, {acc:catAccount(inv.category), cr:a}]); } }
    else if (x.src === "open" && C.pre && !x.booked)
      add(sd, "assets", x.id, `أصل افتتاحي: ${nm_}`, [{acc:"1401", dr:C.cost}, {acc:"1402", cr:C.acc0}, ...capital(r2(C.cost - C.acc0))]);
    else if (x.src === "partner"){ const i = Math.max(0, Math.min(P.length - 1, +x.partner || 0));
      add(x.date, "assets", x.id, `${nm_} مقدّم من الشريك ${P[i] ? P[i].name : ""}`, [{acc:"1401", dr:C.cost}, {acc:P.length ? `3101-${i + 1}` : "3101-1", cr:C.cost}]); }
    for (const m of C.M){ if (m.me > endCur) break; add(m.me, "assets", `${x.id}:${m.ym}`, `إهلاك ${nm_} · ${faMName(m.ym)}`, [{acc:"5401", dr:m.amt}, {acc:"1402", cr:m.amt}]); }
    const D = x.disposed;
    if (D && D.date){
      const A = faAccum(C, D.date < sd && C.pre ? sd : D.date), price = r2(n(D.price)), cashAcc = D.pay === "كاش" ? "1101" : D.pay === "تحويل بنكي" ? "1102" : null;
      const g = r2((cashAcc ? price : 0) - (C.cost - A));
      add(D.date, "assets", `${x.id}:out`, `استبعاد ${nm_}${D.reason ? " · " + D.reason : ""}`, [{acc:"1402", dr:A}, ...(cashAcc ? [{acc:cashAcc, dr:price}] : []), {acc:"1401", cr:C.cost},
        g > 0 ? {acc:"4201", cr:g} : {acc:"5502", dr:-g}]);
    }
  }
}

/* ---------- page (المحاسبة ← الأصول الثابتة) ---------- */
const FA = () => S.fa || (S.fa = {f:"live"});
const faCan = () => S.isOwner;
function renderAssets(el){
  const t = today(), endCur = faEndCur(), L = faList(), sd = S.settings.startDate || "", F = FA();
  const R = L.map(x => ({x, ...faState(x, endCur)}));
  const live = R.filter(r => !r.gone), T = k => r2(sumBy(live, r => k(r)));
  const cost = T(r => r.C.cost), acc = T(r => r.A), nbv = T(r => r.nbv), mon = r2(sumBy(live, r => sumBy(r.C.M.filter(m => m.me === endCur), m => m.amt)));
  const used = new Set(L.filter(a => a.src === "inv").map(a => a.invId));
  const cand = S.invoices.filter(v => !v.deleted && isCapexCat(v.category) && !used.has(v.id)).sort((a, b) => a.date < b.date ? 1 : -1);
  const man = accCfg().schedules.map((s, i) => ({s, i})).filter(o => o.s.counter === "1402" || o.s.expense === "5401");
  const opJ = S.journal.filter(j => j.src === "opening" && (j.lines || []).some(l => l.acc === "1401"));
  const lost = L.filter(a => a.src === "inv" && !(faInv(a.invId) && !faInv(a.invId).deleted));
  const shown = R.filter(r => F.f === "all" || (F.f === "live" ? !r.gone : r.gone)).sort((a, b) => (a.gone - b.gone) || (a.x.date < b.x.date ? 1 : -1));
  const wChip = x => { if (!x.warranty) return ""; const d = Math.round((pd(x.warranty) - pd(t)) / 864e5);
    return d < 0 ? "" : d <= 30 ? `<span class="chip warn">الضمان ينتهي ${dmy(x.warranty)}</span>` : `<span class="chip info">ضمان حتى ${dmy(x.warranty)}</span>`; };
  el.innerHTML = `${man.length ? `<div class="note warn" style="margin-bottom:12px"><b>الإهلاك يُحسب الآن من سجل الأصول لكل أصل.</b> في «الإعداد المحاسبي ← الاستحقاقات الشهرية» إهلاك يدوي
      (${man.map(o => `«${esc(o.s.name)}» ${fmt(n(o.s.monthly))} شهرياً`).join("، ")}) سيتكرر مع السجل. بعد تسجيل أصولك هنا احذفه${faCan() ? ` <button class="btn danger sm" type="button" id="fa_rmman" style="margin-inline-start:8px">حذف الإهلاك اليدوي</button>` : "."}</div>` : ""}
    ${opJ.length && L.some(a => a.src === "open" && !a.booked) ? `<div class="note warn" style="margin-bottom:12px">القيد الافتتاحي فيه حساب المعدات (1401). الأصول المسجّلة «قبل بداية البرنامج» دون علامة «موجودة في القيد الافتتاحي» تُضاف فوقه مرة ثانية: افتح الأصل وضع العلامة، أو احذف المعدات من القيد الافتتاحي.</div>` : ""}
    ${lost.length ? `<div class="note warn" style="margin-bottom:12px">فاتورة ${lost.map(a => `«${esc(a.name)}»`).join("، ")} محذوفة أو غير موجودة، فتكلفة الأصل لا تدخل الدفاتر. افتح الأصل واربطه بالفاتورة الصحيحة.</div>` : ""}
    <div class="grid g4" style="margin-bottom:14px">
      <div class="kpi"><span class="l">تكلفة الأصول القائمة</span><span class="v num">${fmt(cost)}</span><span class="small muted">${live.length} أصل</span></div>
      <div class="kpi orange"><span class="l">مجمع الإهلاك</span><span class="v num">${fmt(acc)}</span><span class="small muted">حتى نهاية ${faMName(faYm(t))}</span></div>
      <div class="kpi green"><span class="l">صافي القيمة الدفترية</span><span class="v num">${fmt(nbv)}</span><span class="small muted">${cost ? Math.round(nbv / cost * 100) + "% من التكلفة" : "—"}</span></div>
      <div class="kpi blue"><span class="l">إهلاك ${faMName(faYm(t))}</span><span class="v num">${fmt(mon)}</span><span class="small muted">مصروف لا يخرج نقداً · ${fmt(r2(mon * 12))} سنوياً</span></div></div>
    ${cand.length ? `<div class="card" style="margin-bottom:14px"><h3 style="margin:0 0 6px">فواتير معدات لم تُسجّل في سجل الأصول · ${cand.length}</h3>
      <p class="small muted" style="margin:0 0 8px">تصنيفها مربوط بحساب المعدات، فهي أصل في الدفاتر لكن لا يُحسب لها إهلاك حتى تسجّلها هنا.</p>
      <div class="tw"><table class="fa-t"><tbody>${cand.slice(0, 12).map(v => `<tr><td class="num">${dmy(v.date)}</td><td>${esc(v.supplier || "")}<div class="small muted">${esc(v.category || "")}${v.notes ? " · " + esc(v.notes) : ""}</div></td><td class="n">${money(faInvNet(v))}</td>
        <td style="width:130px">${faCan() ? `<button class="btn sm" type="button" data-fainv="${esc(v.id)}">سجّلها كأصل</button>` : ""}</td></tr>`).join("")}</tbody></table></div></div>` : ""}
    <div class="card"><div class="actions" style="justify-content:space-between;margin-bottom:10px"><div class="actions"><h3 style="margin:0">سجل الأصول الثابتة</h3>
        <div class="seg" id="fa_f">${[["live","قيد الاستخدام"],["gone","المستبعدة"],["all","الكل"]].map(([k, l]) => `<button type="button" data-v="${k}" class="${F.f === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
      ${faCan() ? `<button class="btn" type="button" id="fa_add">+ أصل جديد</button>` : ""}</div>
    <div class="tw"><table class="fa-t fa-main"><thead><tr><th style="width:24%">الأصل</th><th>الشراء</th><th class="n">التكلفة</th><th class="n">الإهلاك الشهري</th><th class="n">مجمع الإهلاك</th><th class="n">القيمة الدفترية</th><th style="width:15%">المستهلك</th></tr></thead><tbody>
    ${shown.length ? shown.map(({x, C, A, nbv: v, gone, full}) => { const p = C.base ? Math.min(100, A / C.base * 100) : 100;
      return `<tr class="fa-row" data-fa="${esc(x.id)}" tabindex="0"><td><b>${esc(x.name || "")}</b><div class="small muted">${esc(x.cat || "")}${x.serial ? " · " + esc(x.serial) : ""}</div>
          <div class="fa-chips">${gone ? `<span class="chip bad">مستبعد ${dmy(x.disposed.date)}</span>` : full ? `<span class="chip info">مستهلك بالكامل</span>` : ""}${gone ? "" : wChip(x)}</div></td>
        <td class="num"><span class="fa-ml">الشراء</span>${dmy(x.date)}<div class="small muted">${FA_SRC[x.src] || ""}</div></td><td class="n"><span class="fa-ml">التكلفة</span>${money(C.cost)}</td>
        <td class="n"><span class="fa-ml">الإهلاك الشهري</span>${gone || full ? '<span class="muted">—</span>' : money(C.monthly)}<div class="small muted">${C.life >= 12 && C.life % 12 === 0 ? `${C.life / 12} سنوات` : `${C.life} شهر`}</div></td>
        <td class="n"><span class="fa-ml">مجمع الإهلاك</span>${money(A)}</td><td class="n"><span class="fa-ml">القيمة الدفترية</span><b>${gone ? '<span class="muted">—</span>' : money(v)}</b></td>
        <td><div class="fa-bar"><i style="width:${p.toFixed(1)}%"></i></div><div class="small muted"><span class="num">${Math.round(p)}%</span>${gone || full ? "" : ` · <span>حتى</span> <span>${MONTHS[+C.endYm.slice(5, 7) - 1]}</span> <span class="num">${C.endYm.slice(0, 4)}</span>`}</div></td></tr>`; }).join("")
      : `<tr><td colspan="7" class="empty">${L.length ? "لا توجد أصول بهذا الاختيار" : "لا توجد أصول مسجّلة بعد. سجّل عربة الطعام والمعدات والأجهزة، ويحسب البرنامج إهلاكها كل شهر ويضعه في قائمة الدخل والميزانية."}</td></tr>`}</tbody></table></div>
    <p class="small muted" style="margin:10px 0 0">طريقة القسط الثابت: (التكلفة − القيمة المتبقية) ÷ العمر بالأشهر، من شهر الشراء، ويُسجّل قيد الإهلاك آخر كل شهر تلقائياً (مدين إهلاك المعدات 5401 / دائن مجمع الإهلاك 1402).${sd ? ` الأصل المشترى قبل <span class="num">${dmy(sd)}</span> يبدأ إهلاكه في الدفاتر من هذا التاريخ بما بقي من عمره.` : ""}</p></div>`;
  el.querySelectorAll("#fa_f [data-v]").forEach(b => b.onclick = () => { F.f = b.dataset.v; renderAssets(el); });
  el.querySelectorAll("[data-fa]").forEach(r => { r.onclick = () => faOpen(r.dataset.fa); r.onkeydown = e => { if (e.key === "Enter") faOpen(r.dataset.fa); }; });
  el.querySelectorAll("[data-fainv]").forEach(b => b.onclick = () => faEdit(null, b.dataset.fainv));
  if ($("#fa_add")) $("#fa_add").onclick = () => faEdit(null);
  if ($("#fa_rmman")) armDelete($("#fa_rmman"), async () => {
    const SC = accCfg().schedules.filter(s => !(s.counter === "1402" || s.expense === "5401")), base = {...S.settings}; delete base.id;
    await write(() => setSettingsDoc({...base, acc: {...(S.settings.acc || {}), schedules: SC}, ...stamp()}), "حُذف الإهلاك اليدوي، والإهلاك الآن من سجل الأصول"); });
  if (S.faOpenId){ const id = S.faOpenId; S.faOpenId = null; if (faList().some(a => a.id === id)) faOpen(id); }
}

/* one asset: its card and its schedule year by year */
function faOpen(id){
  const x = faList().find(a => a.id === id); if (!x) return;
  const endCur = faEndCur(), st = faState(x, endCur), C = st.C, inv = x.src === "inv" ? faInv(x.invId) : null, P = accCfg().partners;
  const yrs = new Map(); if (C.pre && C.acc0) yrs.set("قبل البرنامج", {d: C.acc0});
  C.M.forEach(m => { const y = m.ym.slice(0, 4), o = yrs.get(y) || {d:0, n:0, booked:0}; o.d = r2(o.d + m.amt); o.n++; if (m.me <= endCur) o.booked = r2(o.booked + m.amt); yrs.set(y, o); });
  let run = 0;
  const rows = [...yrs.entries()].map(([y, o]) => { run = r2(run + o.d); return `<tr><td>${y}</td><td class="n">${money(o.d)}${o.n ? `<div class="by"><span class="num">${o.n}</span> شهر</div>` : ""}</td><td class="n">${money(run)}</td><td class="n"><b>${money(r2(C.cost - run))}</b></td></tr>`; }).join("");
  const D = x.disposed, gl = D && D.date ? r2((D.pay ? n(D.price) : 0) - (C.cost - faAccum(C, D.date))) : 0;
  const line = (l, v) => v ? `<div><span class="muted">${l}</span> ${v}</div>` : "";
  $("#sheet").innerHTML = `<div class="entry"><div class="bar" style="margin:0;border:0;padding:0;flex-wrap:nowrap"><h3 style="margin:0">${esc(x.name || "")}</h3><button class="btn ghost sm" type="button" id="fa_x">إغلاق</button></div>
    <div class="fa-info">${line("الفئة:", esc(x.cat || ""))}${line("طريقة الاقتناء:", FA_SRC[x.src] || "")}${line("تاريخ الشراء:", `<span class="num">${dmy(x.date)}</span>`)}
      ${inv ? line("الفاتورة:", `${esc(inv.supplier || "")} · <span class="num">${dmy(inv.date)}</span> · ${money(invTotal(inv))}`) : x.src === "inv" ? line("الفاتورة:", '<span class="neg">غير موجودة</span>') : ""}
      ${x.src === "partner" && P[+x.partner || 0] ? line("الشريك:", esc(P[+x.partner || 0].name)) : ""}
      ${line("التكلفة:", money(C.cost))}${C.salv ? line("القيمة المتبقية:", money(C.salv)) : ""}${line("العمر الإنتاجي:", `${C.life} شهر${C.life % 12 === 0 ? ` (${C.life / 12} سنوات)` : ""}`)}
      ${line("الإهلاك الشهري:", money(C.monthly))}${C.pre ? line("إهلاك ما قبل البرنامج:", `${money(C.acc0)} عن <span class="num">${C.elapsed}</span> شهر${x.booked ? " · موجود في القيد الافتتاحي" : ""}`) : ""}
      ${line("مجمع الإهلاك الآن:", money(st.A))}${line("القيمة الدفترية الآن:", `<b>${money(st.nbv)}</b>`)}
      ${x.serial ? line("الرقم التسلسلي:", esc(x.serial)) : ""}${x.warranty ? line("الضمان حتى:", `<span class="num">${dmy(x.warranty)}</span>`) : ""}${x.notes ? line("ملاحظات:", esc(x.notes)) : ""}
      ${D && D.date ? `<div class="note ${gl < 0 ? "warn" : ""}" style="margin-top:6px">استُبعد في <span class="num">${dmy(D.date)}</span> (${esc(D.reason || "")})${D.pay ? ` وبيع بمبلغ ${money(n(D.price))} ${D.pay === "كاش" ? "نقداً" : "بتحويل بنكي"}` : " دون مقابل"}: ${gl >= 0 ? `ربح ${money(gl)}` : `خسارة ${money(-gl)}`}</div>` : ""}</div>
    <div class="tw" style="margin-top:10px"><table><thead><tr><th>السنة</th><th class="n">إهلاك السنة</th><th class="n">المجمّع</th><th class="n">القيمة الدفترية</th></tr></thead><tbody>${rows || `<tr><td colspan="4" class="empty">لا إهلاك (التكلفة تساوي القيمة المتبقية)</td></tr>`}</tbody></table></div>
    ${faCan() ? `<div class="actions" style="margin-top:12px"><button class="btn" type="button" id="fa_ed">تعديل</button>${D && D.date ? `<button class="btn ghost" type="button" id="fa_undo">إلغاء الاستبعاد</button>` : `<button class="btn ghost" type="button" id="fa_out">استبعاد أو بيع</button>`}
      <button class="btn danger" type="button" id="fa_del" style="margin-inline-start:auto">حذف</button></div>` : ""}</div>`;
  $("#modal").classList.add("open"); $("#fa_x").onclick = closeModal;
  if (!faCan()) return;
  $("#fa_ed").onclick = () => faEdit(id);
  if ($("#fa_out")) $("#fa_out").onclick = () => faDispose(id);
  if ($("#fa_undo")) $("#fa_undo").onclick = async () => { if (faLocked(x, x.disposed.date)) return; const {disposed, ...rest} = strip(x); if (await recWrite("assets", id, rest, null, "أُلغي الاستبعاد")) faOpen(id); };
  armDelete($("#fa_del"), async () => { if (faLockedAny(x)) return; if (await archive("assets", id, "حُذف الأصل، ويمكن استعادته من «السجل والرقابة»")) closeModal(); });
}

/* a change that would rewrite a closed month's figures is refused, as for any other record */
function faLocked(x, ...dates){
  const bad = dates.filter(Boolean).find(d => isLockedDate(d));
  if (bad){ toast(`شهر ${ymName(faYm(bad))} مقفل، ولهذا الأصل قيود فيه. افتحه من الإعدادات ← إقفال الأشهر إذا احتجت.`); return true; }
  return false;
}
const faDates = x => { if (!x) return []; const C = faCalc(x), inv = x.src === "inv" ? faInv(x.invId) : null;
  return [x.date, inv && inv.date, x.src === "open" ? S.settings.startDate : null, ...C.M.filter(m => m.me <= faEndCur()).map(m => m.me), x.disposed && x.disposed.date]; };
const faLockedAny = x => faLocked(x, ...faDates(x));

function faEdit(id, invId){
  const x = id ? faList().find(a => a.id === id) : null, sd = S.settings.startDate || "", P = accCfg().partners;
  const inv0 = invId ? faInv(invId) : null, opBooked = S.journal.some(j => j.src === "opening" && (j.lines || []).some(l => l.acc === "1401"));
  const v = x ? {...x} : {name: inv0 ? (inv0.notes || "") : "", cat: FA_CATS[1][0], src: inv0 ? "inv" : "inv", invId: invId || "", date: inv0 ? inv0.date : today(), cost: inv0 ? faInvNet(inv0) : "",
    salvage: 0, life: FA_CATS[1][1], partner: 0, booked: opBooked, serial: "", warranty: "", notes: ""};
  let lifeTouched = !!x;
  const invs = S.invoices.filter(i => !i.deleted).sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 400);
  const invOpt = i => `<option value="${esc(i.id)}" ${v.invId === i.id ? "selected" : ""}>${dmy(i.date)} · ${esc(i.supplier || "")} · ${esc(i.category || "")} · ${fmt(invTotal(i))}</option>`;
  $("#sheet").innerHTML = `<form class="entry" id="ffa"><h3 style="margin:0">${x ? "تعديل أصل" : "أصل جديد"}</h3>
    <div class="grid g2"><div class="f wide"><label for="fa_n">اسم الأصل</label><input id="fa_n" required maxlength="80" value="${esc(v.name || "")}" placeholder="مثال: شواية شاورما كهربائية 4 أسياخ"></div>
      <div class="f"><label for="fa_c">الفئة</label><select id="fa_c">${FA_CATS.map(([c]) => `<option ${v.cat === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
      <div class="f"><label for="fa_s">طريقة الاقتناء</label><select id="fa_s">${Object.entries(FA_SRC).map(([k, l]) => `<option value="${k}" ${v.src === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="f wide" id="fa_iw"><label for="fa_i">الفاتورة</label><select id="fa_i"><option value="">اختر الفاتورة…</option>${invs.map(invOpt).join("")}</select></div>
      <div class="f" id="fa_pw"><label for="fa_p">الشريك</label><select id="fa_p">${P.length ? P.map((p, i) => `<option value="${i}" ${+v.partner === i ? "selected" : ""}>${esc(p.name)}</option>`).join("") : '<option value="0">رأس المال</option>'}</select></div>
      <div class="f"><label for="fa_d">تاريخ الشراء أو بدء الاستخدام</label><input id="fa_d" type="date" required max="${today()}" value="${esc(v.date || "")}"></div>
      <div class="f"><label for="fa_k">التكلفة قبل الضريبة (ر.س)</label><input id="fa_k" type="number" min="0.01" step="0.01" required inputmode="decimal" value="${esc(v.cost)}"></div>
      <div class="f"><label for="fa_l">العمر الإنتاجي (سنوات)</label><input id="fa_l" type="number" min="0.25" max="50" step="0.25" required value="${r2(n(v.life) / 12)}"></div>
      <div class="f"><label for="fa_v">القيمة المتبقية في نهاية عمره (ر.س)</label><input id="fa_v" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(v.salvage || 0)}"></div>
      <div class="f" id="fa_aw"><label for="fa_a">إهلاك ما قبل بداية البرنامج (ر.س)</label><input id="fa_a" type="number" min="0" step="0.01" inputmode="decimal" value="${has(v.accum0) ? esc(v.accum0) : ""}" placeholder="يُحسب تلقائياً"></div>
      <label class="tag f wide" id="fa_bw" for="fa_b"><input id="fa_b" type="checkbox" ${v.booked ? "checked" : ""}> تكلفته موجودة في القيد الافتتاحي (لا تُضاف مرة ثانية)</label>
      <div class="f"><label for="fa_sn">الرقم التسلسلي (اختياري)</label><input id="fa_sn" maxlength="60" value="${esc(v.serial || "")}"></div>
      <div class="f"><label for="fa_w">الضمان حتى (اختياري)</label><input id="fa_w" type="date" value="${esc(v.warranty || "")}"></div>
      <div class="f wide"><label for="fa_nt">ملاحظات (اختياري)</label><input id="fa_nt" maxlength="200" value="${esc(v.notes || "")}"></div></div>
    <div class="note" id="fa_pv" style="margin:0"></div>
    <div class="actions"><button class="btn" type="submit">حفظ</button><button class="btn ghost" type="button" id="fa_x">إغلاق</button></div></form>`;
  $("#modal").classList.add("open"); $("#fa_x").onclick = closeModal;
  const g = id_ => $("#" + id_);
  const read = () => ({name: g("fa_n").value.trim(), cat: g("fa_c").value, src: g("fa_s").value, invId: g("fa_s").value === "inv" ? g("fa_i").value : "",
    partner: g("fa_s").value === "partner" ? +g("fa_p").value || 0 : 0, date: g("fa_d").value, cost: r2(n(g("fa_k").value)), life: Math.max(1, Math.round(n(g("fa_l").value) * 12)),
    salvage: r2(n(g("fa_v").value)), ...(g("fa_s").value === "open" && g("fa_a").value !== "" ? {accum0: r2(n(g("fa_a").value))} : {}),
    booked: g("fa_s").value === "open" && g("fa_b").checked, serial: g("fa_sn").value.trim(), warranty: g("fa_w").value, notes: g("fa_nt").value.trim()});
  const sync = () => {
    const s = g("fa_s").value, r = read(), pre = s === "open" && sd && r.date && r.date < sd;
    g("fa_iw").hidden = s !== "inv"; g("fa_pw").hidden = s !== "partner"; g("fa_aw").hidden = !pre; g("fa_bw").hidden = !pre;
    let msg = "";
    if (s === "open" && sd && r.date && r.date >= sd) msg = `<span class="neg">الأصل المشترى بعد بداية البرنامج (<span class="num">${dmy(sd)}</span>) تسجّل فاتورته أولاً ثم تختار «من فاتورة مسجّلة».</span>`;
    else if (s === "inv" && !r.invId) msg = "اختر الفاتورة التي اشتريت بها الأصل.";
    else if (r.cost > 0 && n(r.life) > 0){ const C = faCalc({...r, accum0: r.accum0});
      if (pre && !has(r.accum0)) g("fa_a").placeholder = `تلقائياً: ${fmt(C.acc0)}`;
      const inv = s === "inv" ? faInv(r.invId) : null, over = inv && r.cost > faInvNet(inv) + 0.005;
      msg = `${over ? `<span class="neg">التكلفة أكبر من صافي الفاتورة (${fmt(faInvNet(inv))}).</span><br>` : ""}الإهلاك الشهري <b class="num">${fmt(C.monthly)}</b> ر.س لمدة <span class="num">${C.rem}</span> شهر، من ${faMName(C.first)} حتى ${faMName(C.endYm)}${pre ? ` · إهلاك ما قبل البرنامج ${fmt(C.acc0)} عن <span class="num">${C.elapsed}</span> شهر` : ""}${pre && r.booked ? `<br><span class="small muted">إذا كان القيد الافتتاحي يسجّل قيمته الحالية فقط (بدون مجمع إهلاك)، أدخل تلك القيمة في التكلفة واجعل إهلاك ما قبل البرنامج صفراً.</span>` : ""}${inv && !isNonExpCat(inv.category) ? `<br><span class="small muted">تصنيف الفاتورة «${esc(inv.category || "")}» مصروف، فيُنقل مبلغ الأصل منه إلى حساب المعدات ولا يُحسب مصروفاً.</span>` : ""}`; }
    g("fa_pv").innerHTML = msg; g("fa_pv").hidden = !msg;
  };
  g("fa_c").onchange = () => { if (!lifeTouched){ const c = FA_CATS.find(z => z[0] === g("fa_c").value); if (c) g("fa_l").value = r2(c[1] / 12); } sync(); };
  g("fa_l").oninput = () => { lifeTouched = true; sync(); };
  g("fa_i").onchange = () => { const i = faInv(g("fa_i").value); if (i){ g("fa_d").value = i.date; if (!x || !n(g("fa_k").value)) g("fa_k").value = faInvNet(i); if (!g("fa_n").value.trim() && i.notes) g("fa_n").value = i.notes; } sync(); };
  ["fa_s","fa_d","fa_k","fa_v","fa_a","fa_p","fa_b"].forEach(k => { g(k).addEventListener("input", sync); g(k).addEventListener("change", sync); });
  sync();
  g("ffa").onsubmit = async e => { e.preventDefault(); const r = read();
    if (r.src === "inv" && !r.invId) return toast("اختر الفاتورة");
    if (r.src === "open" && sd && r.date >= sd) return toast(`الأصل المشترى بعد ${dmy(sd)} سجّل فاتورته ثم اختر «من فاتورة مسجّلة»`);
    if (!(r.cost > 0)) return toast("أدخل التكلفة");
    if (r.salvage >= r.cost) return toast("القيمة المتبقية يجب أن تكون أقل من التكلفة");
    if (r.src === "inv"){ const inv = faInv(r.invId), others = sumBy(faList().filter(a => a.src === "inv" && a.invId === r.invId && a.id !== id), a => n(a.cost));
      if (inv && r.cost + others > faInvNet(inv) + 0.005) return toast(`مجموع أصول هذه الفاتورة (${fmt(r.cost + others)}) أكبر من صافيها (${fmt(faInvNet(inv))})`); }
    const keep = x ? {...strip(x)} : {}; delete keep.accum0;
    const data = {...keep, ...r}; if (x && x.disposed) data.disposed = x.disposed;
    const money_ = ["cost","salvage","life","date","src","invId","accum0","booked","partner"];
    if (x && money_.some(k => audJ(x[k] ?? null) !== audJ(data[k] ?? null)) && (faLockedAny(x) || faLocked(data, ...faDates(data)))) return;
    if (!x && faLocked(data, ...faDates(data))) return;
    if (await recWrite("assets", id || null, data, null, x ? "تم حفظ التعديل" : "أُضيف الأصل")){ closeModal(); if (S.view === "accounting") renderAccounting(); } };
}

function faDispose(id){
  const x = faList().find(a => a.id === id); if (!x) return;
  $("#sheet").innerHTML = `<form class="entry" id="ffd"><h3 style="margin:0">استبعاد ${esc(x.name || "")}</h3>
    <div class="grid g2"><div class="f"><label for="fd_d">التاريخ</label><input id="fd_d" type="date" required max="${today()}" min="${esc(x.date || "")}" value="${today()}"></div>
      <div class="f"><label for="fd_r">السبب</label><select id="fd_r">${FA_DISP.map(r => `<option>${r}</option>`).join("")}</select></div>
      <div class="f"><label for="fd_pay">المقابل</label><select id="fd_pay"><option value="">بدون مقابل</option><option>كاش</option><option>تحويل بنكي</option></select></div>
      <div class="f" id="fd_pw"><label for="fd_p">مبلغ البيع (ر.س)</label><input id="fd_p" type="number" min="0" step="0.01" inputmode="decimal" value="0"></div></div>
    <div class="note" id="fd_pv" style="margin:0"></div>
    <div class="actions"><button class="btn danger" type="submit">تأكيد الاستبعاد</button><button class="btn ghost" type="button" id="fd_x">رجوع</button></div></form>`;
  $("#fd_x").onclick = () => faOpen(id);
  const sync = () => { const d = $("#fd_d").value, pay = $("#fd_pay").value, p = pay ? r2(n($("#fd_p").value)) : 0; $("#fd_pw").hidden = !pay;
    if (!d) return; const C = faCalc({...x, disposed:{date:d}}), A = faAccum(C, d), nbv = r2(C.cost - A), g = r2(p - nbv);
    $("#fd_pv").innerHTML = `القيمة الدفترية في هذا التاريخ <b class="num">${fmt(nbv)}</b> (التكلفة ${fmt(C.cost)} − الإهلاك ${fmt(A)}). ${Math.abs(g) < 0.005 ? "لا ربح ولا خسارة." : g > 0 ? `ربح بيع <b class="num">${fmt(g)}</b> يدخل الإيرادات الأخرى.` : `خسارة <b class="num neg">${fmt(-g)}</b> تدخل المصروفات.`}${pay ? ` ويدخل ${fmt(p)} ${pay === "كاش" ? "الخزنة" : "البنك"}.` : ""}`; };
  ["fd_d","fd_pay","fd_p"].forEach(k => { $("#" + k).oninput = sync; $("#" + k).onchange = sync; }); sync();
  $("#ffd").onsubmit = async e => { e.preventDefault();
    const d = $("#fd_d").value, pay = $("#fd_pay").value, D = {date:d, reason:$("#fd_r").value, pay, price: pay ? r2(n($("#fd_p").value)) : 0};
    if (faLocked(x, d)) return;
    if (await recWrite("assets", id, {...strip(x), disposed:D}, null, "تم استبعاد الأصل")) faOpen(id); };
}

document.head.insertAdjacentHTML("beforeend", `<style>
.fa-t{width:100%}.fa-t td{vertical-align:top}.fa-main{min-width:820px}
.fa-row{cursor:pointer}.fa-row:hover td{background:var(--head)}.fa-row:focus-visible{outline:2px solid var(--ink);outline-offset:-2px}
.fa-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.fa-chips:empty{display:none}
.fa-bar{height:8px;border-radius:5px;background:var(--head);border:1px solid var(--line);overflow:hidden;margin-top:4px}.fa-bar i{display:block;height:100%;background:var(--red)}
.fa-ml{display:none}
@media (max-width:760px){.fa-main{min-width:0!important}.fa-main,.fa-main tbody{display:block}.fa-main thead{display:none}
.fa-main tr{display:grid;grid-template-columns:1fr 1fr;gap:8px 14px;padding:12px 10px;border-bottom:1px solid var(--line)}.fa-main td{border:0!important;padding:0!important;text-align:start!important}
.fa-main td:first-child,.fa-main td:last-child,.fa-main td.empty{grid-column:1/-1}.fa-ml{display:block;font-size:12px;color:var(--muted);font-weight:700}}
.fa-info{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:6px 18px;margin-top:10px;font-size:14px}.fa-info .note{grid-column:1/-1}
</style>`);
