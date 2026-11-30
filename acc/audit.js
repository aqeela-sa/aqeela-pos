/* ---------- AUDIT & CONTROLS (السجل والرقابة) ----------
   One page that answers «who did what, when, and is any of it worth a second look»:
   · تنبيهات الرقابة: what a manager should glance at. From the accounting records: entries recorded long after their date,
     edits to old records, changed amounts or dates, deletions, edits to someone else's entry, large amounts. From the cashier:
     voids (a paid order voided first), discounts over the limit, totals lowered after the order was rung up, drawer payouts and
     drawer or card-terminal differences at close.
   · سجل النشاط: every add / edit / delete / restore with its field-by-field change (before → after), filtered by person, type
     and action. Each record keeps its last ten changes (recWrite), each with the full record as it stood before; the state after
     a change is the next change's «before», or the record as it is now.
   · رقابة الكاشير: the cashier signals added up per cashier for the period.
   · الأرشيف: deleted records, restorable (unchanged from before).
   An alert the owner has looked at can be marked «تمت المراجعة»: kept in the settings (audOk, newest last, capped) and hidden
   unless asked for. The limits live in settings.audCfg and are editable from the page. */

const AUD_DEF = {late:3, big:5000, disc:30, drawer:5, buy:1000, drawerDay:300, other1:200, other2:3000};
const audCfg = () => ({...AUD_DEF, ...(S.settings.audCfg || {})});
const AUD_TABS = [["alerts","تنبيهات الرقابة"],["log","سجل النشاط"],["pos","رقابة الكاشير"],["arch","الأرشيف"]];
const AUD_SEV = {3:["مهم","bad"], 2:["للمراجعة","warn"], 1:["معلومة","info"]};
const AUD_VIA = {pin:"برمز المدير", remote:"بموافقة المدير عن بُعد", open:"بصلاحية مفتوحة مؤقتاً"};
const AUD_F = {date:"التاريخ", cash:"كاش", mada:"مدى", visa:"فيزا", delivery:"تطبيقات التوصيل", transfer:"تحويلات", credit:"آجل",
  supplier:"المورد", category:"التصنيف", beforeTax:"قبل الضريبة", vat:"الضريبة", pay:"طريقة الدفع", status:"الحالة", no:"الرقم",
  notes:"الملاحظات", production:"تكلفة إنتاج", buyer:"المشتري", qty:"الكمية", unit:"الوحدة", split:"التقسيم", employee:"الموظف",
  type:"النوع", amount:"المبلغ", source:"المصدر", desc:"البيان", app:"التطبيق", from:"من", to:"إلى", actualCash:"الكاش الفعلي",
  actualBank:"البنك الفعلي", deposit:"الإيداع", withdraw:"السحب", src:"المصدر", lines:"البنود", name:"الاسم", aliases:"الأسماء البديلة",
  terms:"التعامل", phone:"الجوال", vatNo:"الرقم الضريبي", invoiceIds:"الفواتير المسددة", att:"المرفق", role:"الوظيفة", kind:"النوع",
  salary:"الراتب", basic:"الأساسي", housing:"السكن", payDefault:"طريقة الصرف", active:"على رأس العمل", start:"بداية العمل",
  leave:"ترك العمل", nationality:"الجنسية", iqamaNo:"رقم الإقامة", iqamaExp:"انتهاء الإقامة", insExp:"انتهاء التأمين",
  healthExp:"انتهاء الشهادة الصحية", gender:"الجنس", birthDate:"تاريخ الميلاد", staffId:"الموظف", month:"الشهر",
  approvedAt:"وقت الاعتماد", price:"السعر", rates:"معدلات الاستهلاك", min:"الحد الأدنى", est:"التقدير", approvedBy:"اعتمده",
  partnerOk:"موافقة الشريك", invId:"الفاتورة", raisedBy:"طلبه", orderedAt:"وقت الطلب", receivedAt:"وقت الاستلام",
  cashApproved:"اعتماد الخزنة", bankApproved:"اعتماد البنك", reason:"السبب", item:"الصنف", cost:"التكلفة", recipe:"الوصفة",
  cat:"الفئة", life:"العمر بالأشهر", salvage:"القيمة المتبقية", accum0:"إهلاك ما قبل البرنامج", booked:"في القيد الافتتاحي", serial:"الرقم التسلسلي",
  warranty:"الضمان حتى", disposed:"الاستبعاد", partner:"الشريك"};
const AUD_MONEY = new Set(["cash","mada","visa","delivery","transfer","credit","beforeTax","vat","amount","actualCash","actualBank",
  "deposit","withdraw","salary","basic","housing","price","est","cost","salvage","accum0"]);
const AUD_SKIP = new Set(["id","by","updatedAt","deleted","deletedBy","deletedAt","history"]);
/* entered later than its date is normal for these (an approval, a count typed in the next morning) */
const AUD_NOLAG = new Set(["recon","stockCounts","ingCounts"]);

const audE = v => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
/* JSON with the keys sorted, so an object saved again in another key order is not counted as a change */
const audJ = v => JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, q) => (o[q] = x[q], o), {}) : x);
const audDays = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const audDay = t => { const d = new Date(t); return isNaN(d) ? "" : iso(d); };

/* the fields one change touched: [{k, x (before), y (after), money, obj}] */
function audDiff(a, b){
  const out = [], keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys){
    if (AUD_SKIP.has(k)) continue;
    const x = a ? a[k] : undefined, y = b ? b[k] : undefined;
    if (audE(x) && audE(y)) continue;
    if ((x && typeof x === "object") || (y && typeof y === "object")){ if (audJ(x ?? null) !== audJ(y ?? null)) out.push({k, obj:true}); continue; }
    if (AUD_MONEY.has(k) ? r2(n(x)) === r2(n(y)) : String(x ?? "") === String(y ?? "")) continue;
    out.push({k, x, y, money: AUD_MONEY.has(k)});
  }
  /* the date first, then money, then the rest */
  return out.sort((p, q) => (q.k === "date") - (p.k === "date") || (q.money ? 1 : 0) - (p.money ? 1 : 0));
}
const audV = (k, v) => {
  if (audE(v)) return '<span class="muted">فارغ</span>';
  if (typeof v === "boolean") return v ? "نعم" : "لا";
  if (AUD_MONEY.has(k)) return money(n(v));
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return `<span class="num">${dmy(v)}</span>`;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return `<span class="num">${when(v)}</span>`;
  if ((k === "staffId" || k === "approvedBy" || k === "raisedBy") && S.names && S.names[v]) return esc(S.names[v]);
  return esc(String(v).slice(0, 80));
};
const audDiffHtml = D => D.length ? `<div class="au-df">${D.map(d => `<span class="au-d ${d.money || d.k === "date" ? "hot" : ""}"><b>${AUD_F[d.k] || "بيانات أخرى"}</b>${d.obj ? " تغيّرت"
  : `: <del>${audV(d.k, d.x)}</del> ← <ins>${audV(d.k, d.y)}</ins>`}</span>`).join("")}</div>` : "";

/* the amount a record moves, for «مبلغ كبير» */
function audAmt(coll, x){
  if (!x) return 0;
  if (coll === "invoices") return n(invTotal(x));
  if (coll === "sales") return n(saleTotal(x));
  if (["custody","appTransfers","payments","advances"].includes(coll)) return n(x.amount);
  if (coll === "assets") return n(x.cost);
  return 0;
}

/* every recorded change, newest first: {coll, x (the record now), h (the change), i, before, after} */
function audLog(){
  const L = [];
  for (const [coll, key] of Object.entries(KEY)) for (const x of (S.raw[key] || [])){
    const H = Array.isArray(x.history) ? x.history : [];
    H.forEach((h, i) => { if (h && h.at) L.push({coll, x, h, i, before: h.before || null, after: i === 0 ? strip(x) : (H[i - 1].before || null)}); });
  }
  return L.sort((a, b) => a.h.at < b.h.at ? 1 : a.h.at > b.h.at ? -1 : 0);
}

/* the accounting alerts of the period */
function audAccAlerts(R){
  const C = audCfg(), A = [], owner = S.isOwner ? S.uid : null;
  for (const e of audLog()){
    const {coll, x, h, before, after} = e, day = audDay(h.at);
    if (!day || !inR(day, R)) continue;
    const rd = (before && before.date) || (after && after.date) || x.date, dated = DATED.has(coll) && /^\d{4}-\d{2}-\d{2}$/.test(rd || "");
    const lag = dated ? audDays(rd, day) : 0, old = dated && !AUD_NOLAG.has(coll) && lag > C.late;
    const msgs = []; let sev = 0, D = null;
    const up = (s, t) => { msgs.push(t); if (s > sev) sev = s; };
    const maker = creatorOf(x), other = h.action !== "create" && maker && h.by && h.by !== maker && h.by !== owner;
    if (h.action === "create"){
      if (old) up(2, `سُجّل بعد ${lag} يوم من تاريخه`);
      const amt = audAmt(coll, after); if (amt >= C.big) up(1, `مبلغ كبير: ${fmt(amt)}`);
      /* the constitution's purchase limit: raw materials and packaging above it go through an approved purchase request */
      if (coll === "invoices" && C.buy > 0 && amt > C.buy && after && !after.po && isProd(after))
        up(2, `مشتريات فوق حد الاعتماد (${fmt(C.buy)}) بدون طلب شراء معتمد`);
      /* other expenses (maintenance, marketing, fees…): above other1 the general manager approves, above other2 both partners.
         An invoice paid from custody is checked once, on the invoice, not again on its custody spend «inv_…» */
      const other = after && !isProd(after) && !isNonExpCat(after.category) && catAccount(after.category) !== "5405"
        && (coll === "invoices" || (coll === "custody" && after.type === "صرف من العهدة" && !String(x.id).startsWith("inv_")));
      if (other && C.other2 > 0 && amt > C.other2) up(2, `مصروف فوق ${fmt(C.other2)}: يحتاج موافقة الشريكين`);
      else if (other && C.other1 > 0 && amt > C.other1 && owner && h.by && h.by !== owner) up(2, `مصروف فوق ${fmt(C.other1)} أدخله غير المدير العام: يحتاج اعتماده`);
    } else if (h.action === "edit"){
      D = audDiff(before, after);
      const mon = D.filter(d => d.money), dt = D.find(d => d.k === "date");
      if (dt) up(3, `غيّر التاريخ من ${dmy(dt.x || "") || "—"} إلى ${dmy(dt.y || "") || "—"}`);
      if (mon.length){ const a0 = audAmt(coll, before), a1 = audAmt(coll, after);
        up(old ? 3 : 2, `${old ? `تعديل مبلغ في سجل عمره ${lag} يوم` : "تعديل مبلغ"}${a0 !== a1 && (a0 || a1) ? `: ${fmt(a0)} ← ${fmt(a1)}` : ""}`); }
      else if (old && D.length) up(2, `تعديل سجل عمره ${lag} يوم`);
    } else if (h.action === "delete"){
      const amt = audAmt(coll, before || x);
      up(x.deleted && e.i === 0 ? (amt ? 3 : 2) : 1, x.deleted && e.i === 0 ? "حذف (ما زال في الأرشيف)" : "حذف ثم استُعيد لاحقاً");
    } else if (h.action === "restore") up(1, "استعادة من الأرشيف");
    if (other) up(2, `${sev ? "السجل أدخله" : "عدّل سجلاً أدخله"} ${nm(maker)}`);
    if (sev) A.push({src:"acc", key:`${coll}|${x.id}|${h.at}`, at: Date.parse(h.at), sev, who: nm(h.by), act: ACT[h.action]?.[0] || h.action,
      what: COLL_LABEL[coll] || coll, desc: recDesc(coll, after || before || x), msgs, diff: D});
  }
  return A;
}

/* the cashier's orders and shifts of the period (as far as they are loaded), test ones kept apart as elsewhere */
function audPos(R){
  const P = S.pos; if (!P || !P.ready || P.err) return null;
  const {orders, sday} = posSrc(), seen = new Set();
  const sh = [...(S.posOld ? S.posOld.shifts : []), ...(P.shifts || [])].filter(z => posTestOk(z) && z.day && inR(z.day, R) && !seen.has(z.id) && seen.add(z.id));
  const od = (orders || []).filter(o => { if (!posTestOk(o)) return false; const d = (o.shiftId && sday.get(o.shiftId)) || o.day; return d && inR(d, R); });
  return {orders: od, shifts: sh, from: (S.posOld && S.posOld.from) || P.from};
}
const audDisc = o => { const a = n(o.discount && o.discount.amount), st = n(o.subtotal); return {a, p: st ? a / st * 100 : 0}; };
const audLow = o => (o.edits || []).filter(e => n(e.to) < n(e.from) - 0.004);
function audPosAlerts(R){
  const X = audPos(R); if (!X) return [];
  const C = audCfg(), A = [];
  for (const o of X.orders){
    const no = o.no ?? "", base = `طلب ${no}${POS_TYPE[o.type] ? " · " + POS_TYPE[o.type] : ""}`, who = o.cashierName || "";
    if (o.status === "void" && o.void){
      const v = o.void, paid = !v.unpaid;
      A.push({src:"pos", key:`pos|${o.id}|void`, at: n(v.at) || n(o.ts), sev: paid ? 3 : 2, who: v.cashierName || who, act:"إلغاء طلب", what:"الكاشير",
        desc: `${base} · ${fmt(n(o.total))}`, msgs: [paid ? `أُلغي بعد الدفع ${AUD_VIA[v.via] || "بموافقة المدير"}` : "أُلغي قبل الدفع", v.reason ? `السبب: ${v.reason}` : ""].filter(Boolean)});
      continue;
    }
    if (o.discount && o.discount.by !== "loyalty"){ const d = audDisc(o);
      if (d.a > 0 && d.p >= C.disc - 1e-9) A.push({src:"pos", key:`pos|${o.id}|disc`, at: n(o.discount.at) || n(o.ts), sev: 2, who, act:"خصم", what:"الكاشير",
        desc: `${base} · خصم ${fmt(d.a)} من ${fmt(n(o.subtotal))}`, msgs: [`نسبة الخصم ${Math.round(d.p)}%`, o.discount.reason ? `السبب: ${o.discount.reason}` : "", AUD_VIA[o.discount.via] || ""].filter(Boolean)}); }
    const low = audLow(o);
    if (low.length){ const f = low[0], l = low[low.length - 1];
      A.push({src:"pos", key:`pos|${o.id}|low`, at: n(l.at) || n(o.ts), sev: 2, who: l.by || who, act:"تخفيض طلب", what:"الكاشير",
        desc: `${base} · ${fmt(n(f.from))} ← ${fmt(n(l.to))}`, msgs: [`عُدّل الطلب بعد تسجيله فنزل إجماليه ${fmt(r2(n(f.from) - n(l.to)))}`]}); }
  }
  /* the constitution's daily cap on drawer payouts, per business day */
  { const byDay = new Map(); for (const z of X.shifts) (z.moves || []).filter(m => m.kind === "out").forEach(m => byDay.set(z.day, r2((byDay.get(z.day) || 0) + n(m.amount))));
    if (C.drawerDay > 0) for (const [d, t] of byDay) if (t > C.drawerDay + 0.004) A.push({src:"pos", key:`pos|day|${d}|cap`, at: pd(d).getTime() + 86399e3, sev: 3, who: "", act:"تجاوز سقف الدرج", what:"الكاشير",
      desc: `${dmy(d)} · صُرف ${fmt(t)} من الدرج`, msgs: [`السقف اليومي ${fmt(C.drawerDay)}، والزيادة ${fmt(r2(t - C.drawerDay))}`]}); }
  for (const z of X.shifts){
    (z.moves || []).filter(m => m.kind === "out").forEach((m, k) => A.push({src:"pos", key:`pos|${z.id}|out|${m.at || k}`, at: n(m.at) || n(z.openedAt), sev: 1,
      who: m.by || "", act:"صرف من الدرج", what:"الكاشير", desc: `${m.reason || ""} · ${fmt(n(m.amount))}`, msgs: [AUD_VIA[m.via] || ""].filter(Boolean)}));
    const sm = z.summary || {}, d = n(sm.diff), td = sm.tdiff == null ? null : n(sm.tdiff), by = (z.closedBy && z.closedBy.name) || (z.openedBy && z.openedBy.name) || "";
    if (z.status === "closed" && Math.abs(d) >= C.drawer) A.push({src:"pos", key:`pos|${z.id}|diff`, at: n(z.closedAt), sev: d < 0 ? 3 : 1, who: by,
      act: d < 0 ? "عجز في الدرج" : "زيادة في الدرج", what:"الكاشير", desc: `وردية ${dmy(z.day)} · ${d < 0 ? "عجز" : "زيادة"} ${fmt(Math.abs(d))}`, msgs: [z.note ? `السبب المكتوب: ${z.note}` : "بدون سبب مكتوب"]});
    if (z.status === "closed" && td != null && Math.abs(td) >= C.drawer) A.push({src:"pos", key:`pos|${z.id}|term`, at: n(z.closedAt), sev: 2, who: by,
      act:"فرق جهاز الشبكة", what:"الكاشير", desc: `وردية ${dmy(z.day)} · ${td < 0 ? "أقل من المبيعات" : "أكثر من المبيعات"} ${fmt(Math.abs(td))}`, msgs: [z.note ? `السبب المكتوب: ${z.note}` : "بدون سبب مكتوب"]});
  }
  return A;
}

/* ---------- reviewed alerts ---------- */
const audOkSet = () => new Set(S.settings.audOk || []);
async function audMark(keys, on){
  const cur = (S.settings.audOk || []).filter(k => on || !keys.includes(k)), have = new Set(cur);
  if (on) keys.forEach(k => { if (!have.has(k)){ cur.push(k); have.add(k); } });
  return cfSaveSettings({audOk: cur.slice(-2000)}, on ? (keys.length > 1 ? `تمت مراجعة ${keys.length} تنبيه` : "تمت المراجعة") : "أُعيد إلى التنبيهات");
}
function audCfgEdit(){
  const C = audCfg();
  $("#sheet").innerHTML = `<form class="entry" id="faud"><h3 style="margin:0">حدود الرقابة</h3>
    <div class="grid g2"><div class="f"><label for="au_late">التأخير المسموح في التسجيل (أيام)</label><input id="au_late" type="number" min="0" max="60" step="1" value="${C.late}"></div>
      <div class="f"><label for="au_big">مبلغ كبير يُنبَّه عليه (ر.س)</label><input id="au_big" type="number" min="0" step="100" value="${C.big}"></div>
      <div class="f"><label for="au_disc">خصم الكاشير الذي يُنبَّه عليه (%)</label><input id="au_disc" type="number" min="1" max="100" step="1" value="${C.disc}"></div>
      <div class="f"><label for="au_dr">فرق الدرج أو الشبكة الذي يُنبَّه عليه (ر.س)</label><input id="au_dr" type="number" min="0" step="1" value="${C.drawer}"></div>
      <div class="f"><label for="au_buy">حد الشراء دون طلب شراء معتمد (ر.س)</label><input id="au_buy" type="number" min="0" step="100" value="${C.buy}"></div>
      <div class="f"><label for="au_dd">سقف الصرف اليومي من الدرج (ر.س)</label><input id="au_dd" type="number" min="0" step="10" value="${C.drawerDay}"></div>
      <div class="f"><label for="au_o1">مصروفات أخرى تحتاج اعتماد المدير العام فوق (ر.س)</label><input id="au_o1" type="number" min="0" step="50" value="${C.other1}"></div>
      <div class="f"><label for="au_o2">مصروفات أخرى تحتاج موافقة الشريكين فوق (ر.س)</label><input id="au_o2" type="number" min="0" step="100" value="${C.other2}"></div></div>
    <p class="small muted" style="margin:0">أي سجل يُضاف أو يُعدَّل بعد تاريخه بأكثر من الأيام المسموحة يظهر في التنبيهات، وكذلك تعديل المبالغ والتواريخ والحذف دائماً.</p>
    <div class="actions"><button class="btn" type="submit">حفظ</button><button class="btn ghost" type="button" id="au_x">إغلاق</button></div></form>`;
  $("#modal").classList.add("open"); $("#au_x").onclick = closeModal;
  $("#faud").onsubmit = async e => { e.preventDefault();
    const v = {late: Math.max(0, Math.round(n($("#au_late").value))), big: Math.max(0, n($("#au_big").value)), disc: Math.min(100, Math.max(1, n($("#au_disc").value))), drawer: Math.max(0, n($("#au_dr").value)), buy: Math.max(0, n($("#au_buy").value)), drawerDay: Math.max(0, n($("#au_dd").value)), other1: Math.max(0, n($("#au_o1").value)), other2: Math.max(0, n($("#au_o2").value))};
    if (await cfSaveSettings({audCfg: v}, "تم الحفظ")){ closeModal(); renderHistoryList(); } };
}

/* ---------- page ---------- */
const AU = () => S.aud || (S.aud = {tab:"alerts", sev:"all", src:"all", seen:false, who:"", coll:"", act:"", q:"", lim:150});
function viewHistory(){
  const a = AU();
  return `<div class="bar"><h2>السجل والرقابة</h2><div class="actions">${rgPicker()}<button class="btn ghost sm" type="button" id="h_xlsx">تنزيل نسخة إكسل</button></div></div>
    <div class="actions" style="justify-content:space-between;margin-bottom:12px"><div class="seg" role="tablist" id="au_tabs">${AUD_TABS.map(([k, l]) => `<button type="button" role="tab" data-t="${k}" class="${a.tab === k ? "on" : ""}" aria-selected="${a.tab === k}">${l}</button>`).join("")}</div>
      ${S.isOwner ? `<button class="btn ghost sm" type="button" id="au_cfg">حدود الرقابة</button>` : ""}</div>
    <div id="list"></div>`;
}
function bindHistory(){
  $("#h_xlsx").onclick = exportXlsx; rgBind();
  document.querySelectorAll("#au_tabs [data-t]").forEach(b => b.onclick = () => { AU().tab = b.dataset.t; AU().lim = 150;
    document.querySelectorAll("#au_tabs [data-t]").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); }); renderHistoryList(); });
  if ($("#au_cfg")) $("#au_cfg").onclick = audCfgEdit;
}
function renderHistoryList(){
  const el = $("#list"); if (!el) return;
  const a = AU();
  if (a.tab === "log") return audLogTab(el);
  if (a.tab === "pos") return audPosTab(el);
  if (a.tab === "arch") return audArchTab(el);
  return audAlertsTab(el);
}

function audAlertsTab(el){
  const a = AU(), R = curR(), ok = audOkSet(), posOn = !!(S.pos && S.pos.ready && !S.pos.err);
  const all = [...audAccAlerts(R), ...audPosAlerts(R)].sort((p, q) => q.at - p.at);
  const open = all.filter(x => !ok.has(x.key)), cnt = s => open.filter(x => x.sev === s).length;
  const L = all.filter(x => (a.seen || !ok.has(x.key)) && (a.sev === "all" || x.sev === +a.sev) && (a.src === "all" || x.src === a.src));
  const P = audPos(R), gap = P && R[0] < P.from;
  el.innerHTML = `<div class="grid g4" style="margin-bottom:14px">
      <div class="kpi"><span class="l">مهم</span><span class="v num ${cnt(3) ? "neg" : ""}">${cnt(3)}</span><span class="small muted">حذف، تعديل مبالغ قديمة، إلغاء بعد الدفع، عجز</span></div>
      <div class="kpi orange"><span class="l">للمراجعة</span><span class="v num">${cnt(2)}</span><span class="small muted">تأخير في التسجيل، تعديل مبالغ، خصومات وإلغاءات</span></div>
      <div class="kpi blue"><span class="l">معلومة</span><span class="v num">${cnt(1)}</span><span class="small muted">صرف من الدرج، مبالغ كبيرة، استعادة</span></div>
      <div class="kpi green"><span class="l">تمت مراجعته</span><span class="v num">${all.length - open.length}</span><span class="small muted">من ${all.length} تنبيه في ${esc(rgShort())}</span></div></div>
    ${!posOn ? `<div class="note warn" style="margin-bottom:12px">بيانات الكاشير غير محمّلة، فتظهر هنا تنبيهات المحاسبة فقط.</div>` : gap ? `<div class="note" style="margin-bottom:12px">تفاصيل طلبات الكاشير متاحة من <span class="num">${dmy(P.from)}</span>، فما قبله يظهر منه تنبيهات المحاسبة فقط.</div>` : ""}
    <div class="card"><div class="actions" style="justify-content:space-between;margin-bottom:10px">
        <div class="actions"><div class="seg" id="au_sev">${[["all","الكل"],["3","مهم"],["2","للمراجعة"],["1","معلومة"]].map(([k, l]) => `<button type="button" data-v="${k}" class="${a.sev === k ? "on" : ""}">${l}</button>`).join("")}</div>
          <div class="seg" id="au_src">${[["all","الكل"],["acc","المحاسبة"],["pos","الكاشير"]].map(([k, l]) => `<button type="button" data-v="${k}" class="${a.src === k ? "on" : ""}">${l}</button>`).join("")}</div>
          <label class="small au-ck"><input type="checkbox" id="au_seen" ${a.seen ? "checked" : ""}> إظهار ما تمت مراجعته</label></div>
        ${S.isOwner && L.some(x => !ok.has(x.key)) ? `<button class="btn ghost sm" type="button" id="au_all">تمت مراجعة المعروض (${L.filter(x => !ok.has(x.key)).length})</button>` : ""}</div>
      <div class="tw"><table class="au-t"><thead><tr><th style="width:12%">الوقت</th><th style="width:9%">الدرجة</th><th style="width:14%">العملية</th><th style="width:11%">بواسطة</th><th>التفاصيل</th>${S.isOwner ? '<th style="width:118px"></th>' : ""}</tr></thead><tbody>
      ${L.length ? L.slice(0, a.lim).map(x => { const sv = AUD_SEV[x.sev], done = ok.has(x.key);
        return `<tr class="${done ? "au-done" : ""}"><td class="num">${when(x.at)}</td><td><span class="chip ${sv[1]}">${sv[0]}</span></td>
          <td><b>${esc(x.act)}</b><div class="small muted">${esc(x.what)}</div></td><td>${esc(x.who || "—")}</td>
          <td><div>${esc(x.desc)}</div>${x.msgs.length ? `<div class="au-m">${x.msgs.map(m => `<span>${esc(m)}</span>`).join("")}</div>` : ""}${x.diff ? audDiffHtml(x.diff) : ""}</td>
          ${S.isOwner ? `<td><button class="btn ghost sm au-ok" type="button" data-ok="${esc(x.key)}" data-on="${done ? 0 : 1}">${done ? "تراجع" : "✓ تمت المراجعة"}</button></td>` : ""}</tr>`; }).join("")
        : `<tr><td colspan="${S.isOwner ? 6 : 5}" class="empty">${all.length ? "لا توجد تنبيهات بهذا الاختيار" : `لا توجد تنبيهات في ${esc(rgShort())} ✓`}</td></tr>`}</tbody></table></div>
      ${L.length > a.lim ? `<div class="actions" style="justify-content:center;margin-top:10px"><button class="btn ghost sm" type="button" id="au_more">عرض المزيد (${L.length - a.lim})</button></div>` : ""}</div>`;
  el.querySelectorAll("#au_sev [data-v]").forEach(b => b.onclick = () => { a.sev = b.dataset.v; renderHistoryList(); });
  el.querySelectorAll("#au_src [data-v]").forEach(b => b.onclick = () => { a.src = b.dataset.v; renderHistoryList(); });
  $("#au_seen").onchange = e => { a.seen = e.target.checked; renderHistoryList(); };
  if ($("#au_more")) $("#au_more").onclick = () => { a.lim += 150; renderHistoryList(); };
  el.querySelectorAll("[data-ok]").forEach(b => b.onclick = async () => { b.disabled = true; if (await audMark([b.dataset.ok], b.dataset.on === "1")) renderHistoryList(); else b.disabled = false; });
  if ($("#au_all")) $("#au_all").onclick = async () => { const K = L.filter(x => !ok.has(x.key)).map(x => x.key); $("#au_all").disabled = true; if (await audMark(K, true)) renderHistoryList(); else $("#au_all").disabled = false; };
}

function audLogTab(el){
  const a = AU(), R = curR();
  const all = audLog().filter(e => inR(audDay(e.h.at), R));
  const who = [...new Set(all.map(e => e.h.by || ""))], colls = [...new Set(all.map(e => e.coll))];
  const q = a.q.trim().toLowerCase();
  const L = all.filter(e => (!a.who || (e.h.by || "") === a.who) && (!a.coll || e.coll === a.coll) && (!a.act || e.h.action === a.act)
    && (!q || recDesc(e.coll, e.after || e.before || e.x).toLowerCase().includes(q)));
  el.innerHTML = `<div class="card"><div class="grid g4 au-flt">
      <div class="f"><label for="au_who">بواسطة</label><select id="au_who"><option value="">الكل</option>${who.map(u => `<option value="${esc(u)}" ${a.who === u ? "selected" : ""}>${esc(nm(u))}</option>`).join("")}</select></div>
      <div class="f"><label for="au_coll">النوع</label><select id="au_coll"><option value="">الكل</option>${colls.map(c => `<option value="${c}" ${a.coll === c ? "selected" : ""}>${COLL_LABEL[c] || c}</option>`).join("")}</select></div>
      <div class="f"><label for="au_act">العملية</label><select id="au_act"><option value="">الكل</option>${Object.entries(ACT).map(([k, v]) => `<option value="${k}" ${a.act === k ? "selected" : ""}>${v[0]}</option>`).join("")}</select></div>
      <div class="f"><label for="au_q">بحث</label><input id="au_q" type="search" value="${esc(a.q)}" placeholder="مورد، موظف، مبلغ…"></div></div>
    <h3 style="margin:12px 0 8px">سجل النشاط · ${L.length} عملية في ${esc(rgShort())}</h3>
    <div class="tw"><table class="au-t"><thead><tr><th style="width:12%">الوقت</th><th style="width:11%">بواسطة</th><th style="width:10%">العملية</th><th style="width:10%">النوع</th><th style="width:25%">السجل</th><th>ما الذي تغيّر</th></tr></thead><tbody>
    ${L.length ? L.slice(0, a.lim).map(e => { const D = e.h.action === "edit" ? audDiff(e.before, e.after) : null;
      return `<tr><td class="num">${when(e.h.at)}</td><td>${esc(nm(e.h.by))}</td><td><span class="chip ${ACT[e.h.action]?.[1] || "info"}">${ACT[e.h.action]?.[0] || esc(e.h.action)}</span></td>
        <td>${COLL_LABEL[e.coll] || e.coll}</td><td>${esc(recDesc(e.coll, e.after || e.before || e.x))}</td>
        <td>${D ? (D.length ? audDiffHtml(D) : '<span class="muted small">بدون تغيير في البيانات</span>') : `<span class="muted small">${e.h.action === "create" ? "سجل جديد" : e.h.action === "delete" ? "نُقل إلى الأرشيف" : "رجع من الأرشيف"}</span>`}</td></tr>`; }).join("")
      : `<tr><td colspan="6" class="empty">${all.length ? "لا توجد عمليات بهذا الاختيار" : `لا توجد عمليات مسجّلة في ${esc(rgShort())}`}</td></tr>`}</tbody></table></div>
    ${L.length > a.lim ? `<div class="actions" style="justify-content:center;margin-top:10px"><button class="btn ghost sm" type="button" id="au_more">عرض المزيد (${L.length - a.lim})</button></div>` : ""}
    <p class="small muted" style="margin:10px 0 0">يحفظ البرنامج آخر 10 تغييرات لكل سجل، كل تغيير باسم من قام به ووقته وبيانات السجل قبله.</p></div>`;
  $("#au_who").onchange = e => { a.who = e.target.value; a.lim = 150; renderHistoryList(); };
  $("#au_coll").onchange = e => { a.coll = e.target.value; a.lim = 150; renderHistoryList(); };
  $("#au_act").onchange = e => { a.act = e.target.value; a.lim = 150; renderHistoryList(); };
  let t = null; $("#au_q").oninput = e => { a.q = e.target.value; clearTimeout(t); t = setTimeout(() => { renderHistoryList(); const i = $("#au_q"); if (i){ i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 350); };
  if ($("#au_more")) $("#au_more").onclick = () => { a.lim += 150; renderHistoryList(); };
}

function audPosTab(el){
  const R = curR(), X = audPos(R);
  if (!X){ el.innerHTML = `<div class="empty card">${S.pos && S.pos.err ? `تعذّرت قراءة بيانات الكاشير (${esc(S.pos.err)}).` : "جارٍ قراءة بيانات الكاشير…"}</div>`; return; }
  const C = audCfg(), by = new Map();
  const row = k => { k = k || "غير معروف"; if (!by.has(k)) by.set(k, {name:k, n:0, sales:0, dN:0, dA:0, dBig:0, vN:0, vA:0, vPaid:0, lN:0, lA:0, oN:0, oA:0, sN:0, diff:0, short:0}); return by.get(k); };
  for (const o of X.orders){
    const r = row(o.cashierName), t = n(o.total);
    if (o.status === "void"){ const v = o.void || {}, r2_ = row(v.cashierName || o.cashierName); r2_.vN++; r2_.vA += t; if (!v.unpaid) r2_.vPaid++; continue; }
    if (o.status !== "open"){ r.n++; r.sales += t; }
    const d = audDisc(o); if (d.a > 0){ r.dN++; r.dA += d.a; if (d.p >= C.disc - 1e-9) r.dBig++; }
    const low = audLow(o); if (low.length){ r.lN++; r.lA += r2(n(low[0].from) - n(low[low.length - 1].to)); }
  }
  for (const z of X.shifts){
    (z.moves || []).filter(m => m.kind === "out").forEach(m => { const r = row(m.by); r.oN++; r.oA += n(m.amount); });
    if (z.status === "closed"){ const r = row((z.closedBy && z.closedBy.name) || (z.openedBy && z.openedBy.name)); r.sN++; const d = n((z.summary || {}).diff); r.diff += d; if (d < -0.005) r.short += d; }
  }
  const rows = [...by.values()].filter(r => r.n || r.vN || r.oN || r.sN).sort((a, b) => b.sales - a.sales);
  const T = rows.reduce((t, r) => { for (const k of Object.keys(t)) t[k] += r[k]; return t; }, {n:0, sales:0, dN:0, dA:0, dBig:0, vN:0, vA:0, vPaid:0, lN:0, lA:0, oN:0, oA:0, sN:0, diff:0, short:0});
  const pc = (a, b) => b ? `<div class="by">${(a / b * 100).toFixed(1)}% من المبيعات</div>` : "";
  const cells = r => `<td class="n num">${r.n}</td><td class="n">${money(r.sales)}</td>
    <td class="n">${r.dN ? `${money(r.dA)}<div class="by"><span class="num">${r.dN}</span> طلب${r.dBig ? ` · <span class="num neg">${r.dBig}</span> فوق ${C.disc}%` : ""}</div>` : '<span class="muted">—</span>'}</td>
    <td class="n">${r.vN ? `${money(r.vA)}<div class="by"><span class="num">${r.vN}</span> طلب${r.vPaid ? ` · <span class="num neg">${r.vPaid}</span> بعد الدفع` : ""}</div>` : '<span class="muted">—</span>'}</td>
    <td class="n">${r.lN ? `${money(r.lA)}<div class="by"><span class="num">${r.lN}</span> طلب</div>` : '<span class="muted">—</span>'}</td>
    <td class="n">${r.oN ? `${money(r.oA)}<div class="by"><span class="num">${r.oN}</span> بند</div>` : '<span class="muted">—</span>'}</td>
    <td class="n">${r.sN ? `<span class="num ${r.diff < -0.005 ? "neg" : ""}">${r.diff > 0.005 ? "+" : ""}${fmt(r.diff)}</span><div class="by"><span class="num">${r.sN}</span> وردية${r.short < -0.005 ? ` · عجز ${fmt(-r.short)}` : ""}</div>` : '<span class="muted">—</span>'}</td>`;
  el.innerHTML = `${X.from > R[0] ? `<div class="note" style="margin-bottom:12px">تفاصيل طلبات الكاشير متاحة من <span class="num">${dmy(X.from)}</span>.</div>` : ""}
    <div class="grid g4" style="margin-bottom:14px">
      <div class="kpi"><span class="l">الخصومات</span><span class="v num">${fmt(T.dA)}</span><span class="small muted">${T.dN} طلب${T.sales ? ` · ${(T.dA / T.sales * 100).toFixed(1)}% من المبيعات` : ""}</span></div>
      <div class="kpi orange"><span class="l">الإلغاءات</span><span class="v num">${fmt(T.vA)}</span><span class="small muted">${T.vN} طلب${T.vPaid ? ` · ${T.vPaid} بعد الدفع` : ""}</span></div>
      <div class="kpi blue"><span class="l">الصرف من الدرج</span><span class="v num">${fmt(T.oA)}</span><span class="small muted">${T.oN} بند</span></div>
      <div class="kpi ${T.short < -0.005 ? "" : "green"}"><span class="l">فروق الدرج عند الإغلاق</span><span class="v num ${T.diff < -0.005 ? "neg" : ""}">${T.diff > 0.005 ? "+" : ""}${fmt(T.diff)}</span><span class="small muted">${T.sN} وردية${T.short < -0.005 ? ` · مجموع العجز ${fmt(-T.short)}` : ""}</span></div></div>
    <div class="card"><h3 style="margin:0 0 8px">حسب الكاشير · ${esc(rgShort())}</h3>
    <div class="tw"><table class="au-t au-pos"><thead><tr><th>الكاشير</th><th class="n">الطلبات</th><th class="n">المبيعات</th><th class="n">الخصومات</th><th class="n">الإلغاءات</th><th class="n">تخفيض بعد التسجيل</th><th class="n">صرف من الدرج</th><th class="n">فرق الدرج</th></tr></thead><tbody>
    ${rows.length ? rows.map(r => `<tr><td><b>${esc(r.name)}</b></td>${cells(r)}</tr>`).join("") + (rows.length > 1 ? `<tr class="tot"><td><b>الإجمالي</b></td>${cells(T)}</tr>` : "")
      : `<tr><td colspan="8" class="empty">لا توجد طلبات كاشير في ${esc(rgShort())}</td></tr>`}</tbody></table></div>
    <p class="small muted" style="margin:10px 0 0">الإلغاء بعد الدفع والخصم والصرف من الدرج تحتاج موافقة المدير في الكاشير، وتظهر كل واحدة منها بالتفصيل في «تنبيهات الرقابة».</p></div>`;
}

/* the archive, as the page always showed it */
function audArchTab(el){
  const arch = [];
  for (const [coll, key] of Object.entries(KEY)) for (const x of (S.raw[key] || [])) if (x.deleted) arch.push({coll, x});
  arch.sort((a, b) => (b.x.deletedAt || "") < (a.x.deletedAt || "") ? -1 : 1);
  el.innerHTML = `<div class="note" style="margin-bottom:12px">أي سجل يُحذف لا يضيع: ينتقل إلى الأرشيف ويمكن استعادته. الحذف النهائي متاح لمالك البرنامج فقط.</div>
    <div class="card"><h3>الأرشيف (المحذوفات) · ${arch.length}</h3><div class="tw"><table><thead><tr><th>النوع</th><th>السجل</th><th>حُذف بواسطة</th><th>وقت الحذف</th><th></th></tr></thead><tbody>
    ${arch.length ? arch.map(({coll, x}) => `<tr><td>${COLL_LABEL[coll]}</td><td>${esc(recDesc(coll, x))}</td><td>${esc(nm(x.deletedBy))}</td><td class="num">${when(x.deletedAt)}</td>
      <td><div class="actions">${S.canWrite ? `<button class="btn sm" type="button" data-restore="${coll}|${esc(x.id)}">استعادة</button>` : ""}${S.isOwner ? `<button class="btn danger sm" type="button" data-purge="${coll}|${esc(x.id)}">حذف نهائي</button>` : ""}</div></td></tr>`).join("")
      : `<tr><td colspan="5" class="empty">الأرشيف فارغ</td></tr>`}</tbody></table></div></div>`;
  el.querySelectorAll("[data-restore]").forEach(b => b.onclick = () => { const [c, id] = b.dataset.restore.split("|"); restoreRec(c, id); });
  el.querySelectorAll("[data-purge]").forEach(b => armDelete(b, async () => { const [c, id] = b.dataset.purge.split("|"); const ex = findRaw(c, id);
    if (lockReason(c, id, ex, ex, "delete")){ toast("هذا السجل في شهر مقفل، لا يمكن حذفه نهائياً."); return; }
    await write(() => S.db.doc(c + "/" + id).delete(), "تم الحذف النهائي"); }));
}

document.head.insertAdjacentHTML("beforeend", `<style>
.au-t{table-layout:fixed;width:100%}.au-t td{vertical-align:top;overflow-wrap:anywhere}
.au-m{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:4px;font-size:12.5px;color:var(--muted)}.au-m span:not(:last-child)::after{content:"·";margin-inline-start:10px}
.au-df{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.au-d{font-size:12.5px;background:var(--head);border:1px solid var(--line);border-radius:7px;padding:2px 8px;line-height:1.6}
.au-d.hot{border-color:var(--bad);background:var(--bad-bg)}.au-d del{color:var(--muted)}.au-d ins{text-decoration:none;font-weight:800}
.au-done td{opacity:.55}.au-ok{white-space:nowrap}.au-ck{display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.au-pos .tot td{border-top:2px solid var(--ink);font-weight:800}.au-pos{min-width:860px}
.au-flt .f{margin:0}
@media (max-width:760px){.au-t:not(.au-pos),.au-t:not(.au-pos) tbody{display:block;min-width:0!important;width:100%}.au-t:not(.au-pos) thead{display:none}
.au-t:not(.au-pos) tr{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:12px 10px;border-bottom:1px solid var(--line)}
.au-t:not(.au-pos) td{display:block;border:0!important;padding:0!important;width:auto!important}.au-t:not(.au-pos) td:nth-child(n+5){flex-basis:100%}
.au-t:not(.au-pos) td.empty{flex-basis:100%;padding:18px 0!important}.au-t:not(.au-pos) td:nth-child(3) .small{display:inline;margin-inline-start:6px}}
</style>`);
