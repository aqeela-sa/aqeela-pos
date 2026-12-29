/* ---------- دورة المشتريات: طلب ← اعتماد ← شراء ← وصول ← تسجيل ----------
   acc_buyFlow/{id} is one request, passed from screen to screen:
     stage «review»  the branch manager sent it, the operations officer reviews it
           «ask»     returned to the branch manager with a reason
           «buy»     approved: with the purchasing officer (also when the accountant returned it, with a reason)
           «acct»    bought: the branch manager confirms the arrival (recv), then the accountant posts it
           «done»    posted (or nothing was available)   ·   «cancelled»
     lines:[{id, ing, name, unit, ask, ok}]                 ask = asked, ok = approved (0 = removed by the reviewer)
     bills:[{id, supplier, att, lines:[{l, q, u, a}], no, category, invId}]     none:[line ids not found on the market]
     asked / okd / bought / recv / posted = {by, name, at, …}   ·   back = {from, name, at, reason}   ·   log = what happened, by whom
   Nothing touches the accounts before the accountant's approval; then each bill becomes one invoice paid from the buyer's
   custody. Its id comes from the request and the bill, so pressing twice (or a cut connection) never posts it twice.
   The same stages and the same roles are enforced by the database rules (acc_buyFlow in firestore.rules). */

const FL_ROLE = {branch:"branch", approver:"approver", buyer:"buyer", accountant:"accountant"};
const FL_WHERE = {ask:"عند مدير الفرع للتعديل", review:"عند مسؤول التشغيل للاعتماد", buy:"عند مسؤول المشتريات للشراء", acct:"عند المحاسب للمراجعة", done:"سُجّل في الحسابات", cancelled:"ملغي"};
const flQ = v => (Math.round(n(v) * 1000) / 1000).toLocaleString("en-US", {maximumFractionDigits:3, useGrouping:false});
const flNum = v => { const s = String(v == null ? "" : v).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/٫/g, ".").replace(/[,٬\s]/g, ""); const x = parseFloat(s); return Number.isFinite(x) && x > 0 ? x : 0; };
const flQty = v => Math.round(flNum(v) * 1000) / 1000;
const flId = () => Math.random().toString(36).slice(2, 8);
const flAll = () => S.buyFlow || [];
const flAt = p => (p.asked && p.asked.at) || "";
const flTime = at => { if (!at) return ""; const d = new Date(at), h = d.getHours(), t = `<span class="num">${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}</span> ${h < 12 ? "ص" : "م"}`, day = iso(d);
  return `${day === today() ? "اليوم" : day === addDays(today(), -1) ? "أمس" : `<span class="num">${dmy(day)}</span>`} ${t}`; };
/* the buyer writes the price of ONE unit (carton, kg…) and the program multiplies; then the paper invoice's own total must agree
   before anything is sent, so a wrong price, quantity or tax shows on the spot. A bill line keeps {l, q, u: unit price, a: q × u}. */
const flPriceL = u => { u = String(u || "").trim(); return !u || /\s/.test(u) ? "سعر الوحدة" : `سعر ال${u} ${/ة$/.test(u) ? "الواحدة" : "الواحد"}`; };
const flAmt = (q, u) => r2(flQty(q) * flNum(u));
const flUnitP = l => String(l.u != null ? l.u : n(l.q) > 0 ? Math.round(n(l.a) / n(l.q) * 1000) / 1000 : l.a || "");
const flCalc = (q, u) => flAmt(q, u) > 0 ? `<span class="num" dir="ltr">${flQ(flQty(q))} × ${flQ(flNum(u))} = <b>${fmt(flAmt(q, u))}</b></span> ريال` : "";
/* rows = [{name, q, u, a}]. Unit prices are rounded on paper, so a few halalas may differ: they go to the largest line */
const flTol = L => Math.min(1, 0.011 + sumBy(L, x => flQty(x.q) * 0.005));
const flRowSum = L => r2(sumBy(L, x => x.a));
const flSame = (L, paper) => flNum(paper) > 0 && L.length > 0 && Math.abs(r2(flNum(paper) - flRowSum(L))) <= flTol(L);
const flDue = (L, paper) => flSame(L, paper) ? r2(flNum(paper)) : flRowSum(L);
function flPaperMsg(L, paper){
  const t = flNum(paper), s = flRowSum(L); if (!t || !s) return ""; if (flSame(L, paper)) return "مطابق للفاتورة";
  const tol = flTol(L), d = r2(t - s), x = L.find(z => flQty(z.q) > 1 && Math.abs(s - z.a + flNum(z.u) - t) <= tol);
  return `${d > 0 ? "الفاتورة أعلى" : "الفاتورة أقل"} بـ ${fmt(Math.abs(d))} ريال. ` + (x ? `راجع «${x.name}»: اكتب سعر الواحد، لا سعر الكمية كلها.` : Math.abs(s * 1.15 - t) <= tol * 1.15 + 0.01 ? "الأسعار المكتوبة قبل الضريبة. اكتبها شاملة الضريبة." : "راجع الأسعار والكميات.");
}
const flPaperHtml = (k, L, v) => { const ok = flSame(L, v); return `<div class="fl-it"><label>إجمالي الفاتورة الورقية (ريال)<input data-pt="${k}" inputmode="decimal" autocomplete="off" value="${esc(v || "")}"></label><div class="fl-pc ${ok ? "ok" : ""}" data-pc="${k}" aria-live="polite">${esc(flPaperMsg(L, v))}</div></div>`; };
const flPaperShow = (el, k, L, v) => { const c = el.querySelector(`[data-pc="${k}"]`); if (c){ c.textContent = flPaperMsg(L, v); c.classList.toggle("ok", flSame(L, v)); } };
/* may this bill be sent? otherwise the reason is said and its box is marked */
function flPaperOk(el, k, L, v){
  if (flSame(L, v)) return true; const i = el.querySelector(`[data-pt="${k}"]`);
  toast(flNum(v) ? flPaperMsg(L, v) : "اكتب إجمالي الفاتورة الورقية"); if (i){ i.classList.add("fl-bad"); i.scrollIntoView({behavior:"smooth", block:"center"}); } return false;
}
/* the lines as saved, adding up to the paper exactly */
function flBillLines(L, paper){
  const out = L.map(x => ({l:x.id, q:flQty(x.q), u:flNum(x.u), a:x.a})), d = r2(flNum(paper) - flRowSum(L));
  if (d && out.length){ const m = out.reduce((a, b) => b.a > a.a ? b : a); m.a = r2(m.a + d); } return out;
}
const flBillSum = b => r2(sumBy(b.lines || [], l => n(l.a)));
const flSum = p => r2(sumBy(p.bills || [], flBillSum));
const flBought = (p, lid) => sumBy(p.bills || [], b => sumBy((b.lines || []).filter(l => l.l === lid), l => n(l.q)));
const flOkLines = p => (p.lines || []).filter(l => n(l.ok) > 0);
const flLeft = p => flOkLines(p).filter(l => !flBought(p, l.id) && !(p.none || []).includes(l.id));
const flShort = p => p.recv ? flOkLines(p).filter(l => flBought(p, l.id) - n((p.recv.q || {})[l.id]) > (/كجم|لتر/.test(l.unit || "") ? flBought(p, l.id) * 0.01 : 0) + 1e-6) : [];
/* which part of the work this account does: the owner may stand in for anyone */
function flRole(){
  if (S.canEdit) return "owner";
  const m = typeof teamMe === "function" ? teamMe() : null;
  if (m) return m.role === "partner" ? "watch" : FL_ROLE[m.role] || "watch";
  return S.legacy ? "accountant" : "watch";
}
/* a direct purchase (direct:true) starts at «acct»: bought and billed by one person (asked.by). Its arrival is confirmed by another:
   the branch manager, or the operations officer when the branch manager himself bought it (recvBy) */
const flConfirms = p => p.recvBy === "approver" ? "approver" : "branch";
const flArriving = r => flAll().filter(p => p.stage === "acct" && !p.recv && flConfirms(p) === r);
const flMineBack = r => flAll().filter(p => p.direct && p.stage === "buy" && ((p.asked || {}).by === S.uid || (S.canEdit && (p.askRole || "buyer") === r)));
const flTodo = r => r === "branch" ? [...flAll().filter(p => p.stage === "ask"), ...flArriving(r), ...flMineBack(r)] : r === "approver" ? [...flAll().filter(p => p.stage === "review"), ...flArriving(r), ...flMineBack(r)]
  : r === "buyer" ? [...flAll().filter(p => p.stage === "buy" && !p.direct), ...flMineBack(r)] : r === "accountant" ? flAll().filter(p => p.stage === "acct" && !!p.recv) : [];
/* accounts that have nothing but this page load only what it needs: faster on a phone, and no sales or balances on the device */
const flowOnly = () => { if (!isStaff() || typeof teamMe !== "function") return false; const m = teamMe(); if (!m || m.role === "partner") return false; const v = memberViews(m); return v.length === 1 && v[0] === "flow"; };
const FLOW_COLLS = ["ingredients", "buyFlow", "suppliers"];

const flMe = () => (typeof accMyName === "function" ? accMyName() : "") || teamName() || (S.canEdit ? "المالك" : "المحاسب");
const flSign = x => ({by:S.uid || "", name:flMe(), at:new Date().toISOString(), ...x});
const flLog = (p, act) => [...((p && p.log) || []), {...flSign(), act}].slice(-40);
let flBusy = false;
async function flPatch(p, patch, act, msg){
  if (flBusy) return false;
  const cur = flAll().find(x => x.id === p.id);
  if (!cur || cur.stage !== p.stage || cur.updatedAt !== p.updatedAt){ toast("تغيّر هذا الطلب للتو. راجعه ثم أعد المحاولة."); flDraw(true); return false; }
  flBusy = true;
  try {
    let denied = false;
    const ok = await write(async () => { try { await S.db.doc("buyFlow/" + p.id).update({...patch, log:flLog(cur, act), ...stamp()}); } catch(e){ if (e && e.code === "permission-denied") denied = true; else throw e; } }, "");
    if (denied){ toast("لم يُقبل الحفظ: انتقل الطلب إلى خطوة أخرى، أو لا يملك حسابك هذه الخطوة."); return false; }
    if (ok && msg) toast(msg);
    return ok;
  } finally { flBusy = false; }
}

/* ================= قائمة أصناف الشراء =================
   What is really bought, as the shops sell it (carton, tray, tin), apart from the kitchen's ingredients (the spices of the old
   mixes stay there only). The first list was taken from the invoices of 11–12/2026: the buyer's items first, by how often he
   bought them, then what others buy. The owner edits it from the page; it is then kept in settings.buyItems.
   {id, name, unit, ing: the ingredient it enters the stock as (by name here, by id once edited), f: how much of the
   ingredient's unit is in one bought unit}. */
const FL_SEED = [["k1","بطاطس الجوف 4×2.5 كجم","كرتون","بطاطس",10],["k2","خبز أبيض وسط","حبة"],["k3","طماطم","كجم","طماطم"],["k4","خس","كجم","خس"],["k5","جبن برايد شرائح 170 جم","حبة","جبن برايد شرائح"],
  ["k6","زيت عافية ذرة 1.5 لتر","حبة","زيت عافية"],["k7","بيض","صينية","بيض"],["k8","بيبسي 240 مل","كرتون","بيبسي"],["k9","ديو 240 مل","كرتون","ديو"],["k10","ميرندا حمضيات 240 مل","كرتون","ميراند كانز سيتروس"],
  ["k11","قفازات سوداء XL","علبة","قفازات يد"],["k12","قفازات شفافة XL","علبة","قفازات يد"],["k13","ورق زبدة (دجاج)","كرتون","ورق زبده"],["k14","كوب شوربة أبيض 12 أونصة","ربطة","كوب شوربة أرنون"],["k15","طحينية الجميل 10 كجم","تنكة","طحينية جميل"],
  ["k16","زيت قلي 17 لتر","تنكة"],["k17","ملح 4 كجم","حبة","ملح",4],["k18","بيبسي دايت 320 مل","كرتون"],["k19","كاتشب 5 كجم","حبة","كتشاب"],["k20","أكياس ورقية بيضاء رقم 2","ربطة","اكياس ورقية"],["k21","أكياس نفايات 70 جالون","حبة","كيس نفايا"],
  ["k22","مزيل دهون","حبة","مزيل دهون"],["k23","كمامات سوداء","علبة","قناع وجه أسود"],["k24","ماكسي رول","رول"],["k25","رقائق ألومنيوم 45 سم","حبة"],["k26","كوب صلصة أسود 2 أونصة (100 حبة)","علبة"],["k27","مسحوق الكيك","كيس","مسحوق الكيك"],["k28","خميرة 500 جم","حبة"],
  ["k29","لفات حرارية للطابعة 80 مم","كرتون"],["k30","فلفل أسود مطحون","كجم","فلفل أسود"],["k31","بابريكا مطحونة","كجم","بابريكا"],["k32","بصل","كجم","بصل"],
  ["k33","دجاج شاورما","كجم","دجاج شاورما"],["k34","لحم شاورما","كجم","لحم شاورما"],["k35","شحم","كجم","شحم"],["k36","غاز","أسطوانة"],["k37","ماء 330 مل","كرتون"]];
const FL_UNITS = ["كجم","حبة","كرتون","علبة","كيس","ربطة","صينية","تنكة","لتر","أسطوانة","رول","درزن"];
const flKey = v => String(v || "").replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();
function flCatalog(){
  const L = S.settings && S.settings.buyItems, byName = nm => ((S.ingredients || []).find(g => flKey(g.name) === flKey(nm)) || {}).id || "";
  return Array.isArray(L) ? L : FL_SEED.map(([id, name, unit, ing, f]) => ({id, name, unit, ing: ing ? byName(ing) : "", f: f || 1}));
}
/* the list a request is made from: the list above, then what was written by hand in earlier requests; the most requested first */
function flItems(){
  const C = flCatalog(), names = new Set(C.map(x => flKey(x.name))), c = new Map(), past = new Map();
  [...flAll()].filter(p => p.stage !== "cancelled").sort((a, b) => flAt(b) < flAt(a) ? -1 : 1).slice(0, 40).forEach(p => (p.lines || []).forEach(l => { const k = l.cat || "h:" + flKey(l.name); c.set(k, (c.get(k) || 0) + 1);
    if (!l.cat && !names.has(flKey(l.name)) && !past.has(k)) past.set(k, {id:k, name:l.name, unit:l.unit, ing:l.ing || "", f:l.f || 1, hand:true}); }));
  return [...C, ...past.values()].map((x, i) => ({x, i, c:c.get(x.id) || 0})).sort((a, b) => b.c - a.c || a.i - b.i).map(z => z.x);
}
const flSaveList = async L => { const base = {...S.settings}; delete base.id; const ok = await write(() => setSettingsDoc({...base, buyItems:L, ...stamp()}), "حُفظت القائمة"); if (ok) S.settings.buyItems = L; return ok; };
function flList(){
  const L = flCatalog();
  $("#sheet").innerHTML = `<div class="entry fl"><h3 style="margin:0">قائمة أصناف الشراء</h3><p class="small muted" style="margin:0">هذه القائمة تظهر لمدير الفرع عند الطلب. اضغط الصنف لتعديله. الأكثر طلباً يصعد إلى الأعلى وحده.</p>
    <button class="btn fl-2" type="button" id="fk_add">+ إضافة صنف للقائمة</button>
    ${L.map(x => `<button type="button" class="fl-l fl-pick" data-fk="${esc(x.id)}"><b>${esc(x.name)}</b><span class="small muted">${esc(x.unit)}</span></button>`).join("")}
    <button class="btn ghost fl-2" type="button" id="fk_x">إغلاق</button></div>`;
  $("#modal").classList.add("open"); $("#fk_x").onclick = () => { closeModal(); flDraw(true); }; $("#fk_add").onclick = () => flListEdit(null);
  document.querySelectorAll("[data-fk]").forEach(b => b.onclick = () => flListEdit(b.dataset.fk));
}
function flListEdit(id){
  const L = flCatalog().map(x => ({...x})), x = id ? L.find(z => z.id === id) : {id:"k" + flId(), name:"", unit:"كرتون", ing:"", f:1}; if (!x) return;
  const G = (S.ingredients || []).filter(g => !ktIsPrep(g)), U = FL_UNITS.includes(x.unit) ? FL_UNITS : [x.unit, ...FL_UNITS];
  $("#sheet").innerHTML = `<form class="entry fl" id="ffk"><h3 style="margin:0">${id ? "تعديل صنف" : "صنف جديد في القائمة"}</h3>
    <label>اسم الصنف كما يُطلب<input id="fk_n" maxlength="60" required autocomplete="off" value="${esc(x.name)}"></label>
    <label>وحدة الشراء<select id="fk_u">${U.map(u => `<option ${u === x.unit ? "selected" : ""}>${esc(u)}</option>`).join("")}</select></label>
    <label>يدخل المخزون باسم (اختياري)<select id="fk_g"><option value="">لا يدخل المخزون</option>${G.map(g => `<option value="${esc(g.id)}" ${g.id === x.ing ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></label>
    <label id="fk_fw"><span id="fk_fl"></span><input id="fk_f" inputmode="decimal" autocomplete="off" value="${flQ(x.f || 1)}"></label>
    <button class="btn fl-big" type="submit">حفظ</button>${id ? `<button class="btn danger fl-2" type="button" id="fk_d">حذف من القائمة</button>` : ""}<button class="btn ghost fl-2" type="button" id="fk_b">رجوع</button></form>`;
  const hint = () => { const g = G.find(z => z.id === $("#fk_g").value); $("#fk_fw").hidden = !g; if (g) $("#fk_fl").textContent = `كم ${g.unit || "وحدة"} في كل ${$("#fk_u").value}؟`; };
  $("#fk_g").onchange = $("#fk_u").onchange = hint; hint(); $("#fk_b").onclick = flList;
  if ($("#fk_d")) armDelete($("#fk_d"), async () => { if (await flSaveList(L.filter(z => z.id !== id))) flList(); }, "اضغط مرة أخرى للحذف");
  $("#ffk").onsubmit = async e => { e.preventDefault(); const name = normName($("#fk_n").value); if (!name) return;
    if (L.some(z => z.id !== x.id && flKey(z.name) === flKey(name))){ toast("هذا الصنف موجود في القائمة"); return; }
    const ing = $("#fk_g").value, f = ing ? flQty($("#fk_f").value) : 1; if (!f){ toast("اكتب الكمية بالأرقام"); return; }
    Object.assign(x, {name, unit:$("#fk_u").value, ing, f}); if (await flSaveList(id ? L : [...L, x])) flList(); };
}

/* ================= new-arrival sound, the red number ================= */
let flSeen = null, flAudio = null;
["pointerdown", "keydown"].forEach(t => addEventListener(t, () => { try { flAudio = flAudio || new (window.AudioContext || window.webkitAudioContext)(); if (flAudio.state === "suspended") flAudio.resume(); } catch(e){} }, {passive:true, capture:true}));
function flBeep(){
  try { if (!flAudio || flAudio.state !== "running") return;
    [[880, 0], [1175, .16]].forEach(([f, t]) => { const o = flAudio.createOscillator(), g = flAudio.createGain(), t0 = flAudio.currentTime + t; o.frequency.value = f; o.connect(g); g.connect(flAudio.destination);
      g.gain.setValueAtTime(.0001, t0); g.gain.exponentialRampToValueAtTime(.35, t0 + .02); g.gain.exponentialRampToValueAtTime(.0001, t0 + .3); o.start(t0); o.stop(t0 + .32); }); } catch(e){}
}
function flBadge(){
  flBackup();
  const r = flRole(), T = flTodo(r), c = T.length, key = p => p.id + "|" + p.stage + "|" + (p.recv ? 1 : 0);
  document.querySelectorAll('[data-pv="flow"], #pxbot a[href="#flow"]').forEach(a => { let b = a.querySelector(".fl-dot"); if (!c){ if (b) b.remove(); return; } if (!b){ b = document.createElement("b"); b.className = "fl-dot num"; a.appendChild(b); } if (b.textContent !== String(c)) b.textContent = c; });
  /* the owner's five screens: each tab carries its own number, moving as the request moves */
  document.querySelectorAll("[data-fltab]").forEach(t => { const k = flTodo(t.dataset.fltab).length; let b = t.querySelector(".fl-dot"); if (!k){ if (b) b.remove(); return; } if (!b){ b = document.createElement("b"); b.className = "fl-dot num"; t.append(" ", b); } if (b.textContent !== String(k)) b.textContent = k; });
  try { if (r !== "owner" && r !== "watch" && navigator.setAppBadge) (c ? navigator.setAppBadge(c) : navigator.clearAppBadge()).catch(() => {}); } catch(e){}
  if (!S.buyFlowReady) return;
  const now = new Set(T.map(key)), fresh = flSeen ? [...now].filter(k => !flSeen.has(k)) : [];
  flSeen = now;
  if (fresh.length){ flBeep(); try { navigator.vibrate && navigator.vibrate(200); } catch(e){} toast(r === "branch" ? "وصلك تحديث على طلباتك" : "وصلك طلب جديد"); }
}

/* ================= the page ================= */
function viewFlow(){
  const r = flRole();
  document.documentElement.dataset.flow = flowOnly() ? "only" : "";
  const who = r === "owner" ? `<div class="seg" role="tablist" aria-label="الشاشة">${[["watch","المتابعة"],["branch","الطلب والوصول"],["approver","الاعتماد"],["buyer","الشراء"],["accountant","التسجيل"]].map(([k, l]) => `<button type="button" data-fltab="${k}" class="${(S.flTab || "watch") === k ? "on" : ""}">${l}${flTodo(k).length ? ` <b class="fl-dot num">${flTodo(k).length}</b>` : ""}</button>`).join("")}</div>` : "";
  const watch = r === "watch" || (r === "owner" && (S.flTab || "watch") === "watch");
  return `<div class="bar"><h2>المشتريات</h2><div class="actions" style="margin:0">${watch ? rgPicker() : ""}${isStaff() ? `<span class="small muted">${esc(flMe())}</span><a class="btn ghost sm" href="#account">حسابي</a><button class="btn ghost sm" type="button" id="ws_out">خروج</button>` : ""}</div></div>${readonlyNote()}${who}<div id="list" class="fl"></div>`;
}
function bindFlow(){
  if ($("#ws_out")) $("#ws_out").onclick = () => window.__accFb && window.__accFb.user.signOut();
  document.querySelectorAll("[data-fltab]").forEach(b => b.onclick = () => { S.flTab = b.dataset.fltab; S.flOpen = null; render(); });
  flLast = "";
}
let flLast = "", flLate = false;
/* the screen is redrawn only when what it shows changed, and never under a finger typing in one of its boxes */
function flDraw(force){
  const el = $("#list"); if (!el || S.view !== "flow") return;
  if (!force && el.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)){ flLate = true; return; }
  flLate = false;
  if (!S.buyFlowReady && !flAll().length){ el.innerHTML = S.failed && S.failed.buyFlow ? `<div class="empty card">لم تُفتح بيانات المشتريات لهذا الحساب بعد. أبلغ المالك.</div>` : `<div class="empty card">جارٍ التحميل…</div>`; flLast = ""; return; }
  const r0 = flRole(), r = r0 === "owner" ? S.flTab || "watch" : r0, dir = flDir() && flDir().role === r;
  const [html, bind] = (dir ? () => flDirect(r) : {branch:flBranch, approver:flApprover, buyer:flBuyer, accountant:flAcct}[r] || flWatch)();
  if (!force && html === flLast) return;
  flLast = html; el.innerHTML = html; bind(el);
}
document.addEventListener("focusout", () => { if (flLate) setTimeout(() => { if (flLate) flDraw(); }, 250); });
const renderFlow = () => flDraw();
const flRead = () => !S.canWrite;

const flChip = p => `<span class="pill ${p.stage === "done" ? "ok" : p.stage === "cancelled" || p.stage === "ask" ? "bad" : "info"}">${p.stage === "acct" && !p.recv ? "بانتظار تأكيد الوصول" : p.direct && p.stage === "buy" ? "رجع للمشتري للتصحيح" : p.stage === "done" && !(p.bills || []).length ? "لم يتوفر شيء" : FL_WHERE[p.stage] || ""}</span>`;
const flBack = p => p.back && p.back.reason ? `<div class="note warn"><b>أرجعه ${esc(p.back.name || "")}:</b> ${esc(p.back.reason)}</div>` : "";
const flNames = L => L.map(l => `${esc(l.name)} <span class="num">${flQ(l.ok || l.ask)}</span>`).join(" · ");
const flHead = (p, sub) => `<div class="fl-h"><div><h3>${p.direct ? "شراء" : "طلب"} رقم <span class="num">${esc(String(p.no))}</span></h3><div class="small muted">${sub}</div></div></div>`;
const flStep = (id, q, off) => `<div class="fl-st"><button type="button" data-up="${id}" aria-label="زيادة" ${off ? "disabled" : ""}>+</button><input data-q="${id}" inputmode="decimal" autocomplete="off" aria-label="الكمية" value="${q ? flQ(q) : ""}" placeholder="0"><button type="button" data-dn="${id}" aria-label="إنقاص" ${off || !q ? "disabled" : ""}>−</button></div>`;
/* the + and − buttons and the number between them, for any map of quantities */
function flBindSteps(el, get, set){
  el.querySelectorAll("[data-up]").forEach(b => b.onclick = () => { set(b.dataset.up, flQty(n(get(b.dataset.up)) + 1)); flDraw(true); });
  el.querySelectorAll("[data-dn]").forEach(b => b.onclick = () => { set(b.dataset.dn, Math.max(0, flQty(n(get(b.dataset.dn)) - 1))); flDraw(true); });
  el.querySelectorAll("[data-q]").forEach(i => { i.onfocus = () => i.select(); i.oninput = () => set(i.dataset.q, flQty(i.value)); i.onchange = () => { set(i.dataset.q, flQty(i.value)); setTimeout(() => flDraw(), 30); }; });
}
/* return with a reason */
function flReturn(p, to, act, msg, extra){
  $("#sheet").innerHTML = `<form class="entry fl" id="ffb"><h3 style="margin:0">إرجاع الطلب رقم <span class="num">${esc(String(p.no))}</span></h3>
    <div class="f"><label for="fb_r">ما المطلوب تعديله؟</label><textarea id="fb_r" rows="3" maxlength="300" required></textarea></div>
    <button class="btn fl-big" type="submit">إرجاع</button><button class="btn ghost fl-2" type="button" id="fb_x">إغلاق</button></form>`;
  $("#modal").classList.add("open"); $("#fb_x").onclick = closeModal; setTimeout(() => $("#fb_r") && $("#fb_r").focus(), 60);
  $("#ffb").onsubmit = async e => { e.preventDefault(); const reason = $("#fb_r").value.trim(); if (!reason) return;
    if (await flPatch(p, {stage:to, back:flSign({from:p.stage, reason}), ...(extra || {})}, act + ": " + reason, msg)){ S.flOpen = null; closeModal(); flDraw(true); } };
}
/* an item written by hand: the one on the list when the name is there, otherwise kept exactly as written, in any unit */
function flByHand(name, unit, q){
  const x = flItems().find(z => flKey(z.name) === flKey(name)); if (x) return {known:x, q};
  const g = (S.ingredients || []).find(z => flKey(z.name) === flKey(name) && !ktIsPrep(z) && z.unit === unit);
  return {name:normName(name), unit, ing:g ? g.id : "", f:1, q};
}
const flUnitOpts = sel => FL_UNITS.map(u => `<option ${u === sel ? "selected" : ""}>${u}</option>`).join("");
function flAddItem(done){
  $("#sheet").innerHTML = `<form class="entry fl" id="ffi"><h3 style="margin:0">صنف آخر</h3>
    <label>اسم الصنف<input id="fi_n" maxlength="60" required autocomplete="off" list="fi_l"></label><datalist id="fi_l">${flItems().map(x => `<option value="${esc(x.name)}">`).join("")}</datalist>
    <div class="fl-two2"><label>الكمية<input id="fi_q" inputmode="decimal" autocomplete="off" required></label><label>الوحدة<select id="fi_u">${flUnitOpts("حبة")}</select></label></div>
    <button class="btn fl-big" type="submit">إضافة</button><button class="btn ghost fl-2" type="button" id="fi_x">إغلاق</button></form>`;
  $("#modal").classList.add("open"); $("#fi_x").onclick = closeModal; setTimeout(() => $("#fi_n") && $("#fi_n").focus(), 60);
  $("#fi_n").onchange = () => { const x = flItems().find(z => flKey(z.name) === flKey($("#fi_n").value)); if (x){ if (!FL_UNITS.includes(x.unit)) $("#fi_u").insertAdjacentHTML("beforeend", `<option>${esc(x.unit)}</option>`); $("#fi_u").value = x.unit; } };
  $("#ffi").onsubmit = e => { e.preventDefault(); const name = normName($("#fi_n").value), q = flQty($("#fi_q").value); if (!name) return; if (!q){ toast("اكتب الكمية"); return; }
    done(flByHand(name, $("#fi_u").value, q)); closeModal(); flDraw(true); };
}

/* ================= طريقة الدفع =================
   Chosen by whoever paid, for each bill; the accountant sees it and may correct it before posting. {m, s:{c,t,m,u}, who} */
const FL_PAY = [["كاش","كاش"],["تحويل بنكي","تحويل"],["مدى/بطاقة","مدى"],["من العهدة","عهدة"],["مقسّمة","مقسّم"]], FL_PS = [["c","كاش"],["t","تحويل بنكي"],["m","مدى/بطاقة"],["u","من العهدة"]];
const flPayObj = k => { const [t, a, b] = k.split("|"); return t === "D" ? (S.flDir.pay = S.flDir.pay || {m:"", s:{}, who:""}) : t === "B" ? (S.flB[a].pay = S.flB[a].pay || {m:"", s:{}, who:""}) : S.flA[a].pay[b]; };
const flPayLeft = (o, total) => { const d = r2(total - sumBy(FL_PS, ([k]) => flNum((o.s || {})[k]))); return Math.abs(d) < 0.005 && total > 0 ? "مطابق للمجموع" : d > 0 ? `المتبقي ${fmt(d)}` : `زيادة ${fmt(-d)}`; };
function flPayHtml(k, o, total, holders){
  return `<div class="fl-pay"><div class="fl-pl">طريقة الدفع</div><div class="fl-pm" role="group" aria-label="طريقة الدفع">${FL_PAY.map(([m, l]) => `<button type="button" data-pm="${k}" data-m="${m}" aria-pressed="${o.m === m}" class="${o.m === m ? "on" : ""}">${l}</button>`).join("")}</div>
    ${o.m === "مقسّمة" ? `<div class="fl-g fl-g2">${FL_PS.map(([x, l]) => `<label>${l}<input data-ps="${k}" data-x="${x}" inputmode="decimal" autocomplete="off" value="${esc((o.s || {})[x] || "")}"></label>`).join("")}</div><div class="small fl-ch" data-pl="${k}">${flPayLeft(o, total)}</div>` : ""}
    ${holders && (o.m === "من العهدة" || (o.m === "مقسّمة" && flNum((o.s || {}).u) > 0)) ? `<label>تُخصم من عهدة<select data-pw="${k}">${opts(holders, o.who, "اختر صاحب العهدة")}</select></label>` : ""}</div>`;
}
function flPayBind(el, totalOf, keep){
  el.querySelectorAll("[data-pm]").forEach(b => b.onclick = () => { flPayObj(b.dataset.pm).m = b.dataset.m; keep && keep(); flDraw(true); });
  el.querySelectorAll("[data-ps]").forEach(i => { i.onfocus = () => i.select(); i.oninput = () => { const o = flPayObj(i.dataset.ps); (o.s = o.s || {})[i.dataset.x] = i.value; const t = el.querySelector(`[data-pl="${i.dataset.ps}"]`); if (t) t.textContent = flPayLeft(o, totalOf(i.dataset.ps)); keep && keep(); }; if (i.dataset.x === "u") i.onchange = () => setTimeout(() => flDraw(), 30); });
  el.querySelectorAll("[data-pw]").forEach(i => i.onchange = () => { flPayObj(i.dataset.pw).who = i.value; });
}
/* the payment as kept on the bill, or null with a word on what is missing */
function flPayRead(o, total, needWho){
  if (!o || !o.m){ toast("اختر طريقة الدفع"); return null; }
  let pays = null;
  if (o.m === "مقسّمة"){ pays = FL_PS.map(([k, m]) => ({m, a:r2(flNum((o.s || {})[k]))})).filter(x => x.a > 0);
    if (pays.length < 2){ toast("الدفع المقسّم يحتاج مبلغين على الأقل"); return null; }
    if (Math.abs(r2(sumBy(pays, x => x.a)) - total) > 0.005){ toast(`مجموع الأجزاء لا يساوي ${fmt(total)}`); return null; } }
  const cus = o.m === "من العهدة" || (pays || []).some(x => x.m === "من العهدة"); if (cus && needWho && !o.who){ toast("اختر صاحب العهدة"); return null; }
  return {pay:o.m, pays, who:cus ? o.who || "" : ""};
}
const flPayText = b => !b.pay ? "" : b.pay === "مقسّمة" ? (b.pays || []).map(x => `${x.m} <span class="num">${fmt(x.a)}</span>`).join(" + ") : esc(b.pay);

/* ================= تأكيد الوصول ================= */
/* a direct purchase is weighed without showing what the buyer wrote: two independent figures are what makes the check worth having */
function flArriveHtml(r){
  return flArriving(r).map(p => { const L = flOkLines(p).filter(l => flBought(p, l.id)), blind = p.direct && r === "branch"; return `<div class="card fl-c fl-hot">${flHead(p, `${p.direct ? "شراء مباشر · " : ""}اشتراه ${esc((p.bought || {}).name || "")}${p.direct ? " من " + esc(((p.bills || [])[0] || {}).supplier || "") : ""} · ${flTime((p.bought || {}).at)}`)}
      <div class="fl-t">${blind ? "زِن أو عُدّ البضاعة، واكتب ما وصل" : "هل وصلت البضاعة؟"}</div>
      ${blind ? L.map(l => `<div class="fl-r"><b>${esc(l.name)}</b>${flRead() ? "" : `<span class="fl-st"><input class="fl-n" data-rq="${p.id}:${l.id}" inputmode="decimal" autocomplete="off" aria-label="${esc(l.name)}" placeholder="${esc(l.unit)}" value="${esc(((S.flR || {})[p.id] || {})[l.id] || "")}"></span>`}</div>`).join("")
        : L.map(l => `<div class="fl-l"><b>${esc(l.name)}</b><span><b class="num">${flQ(flBought(p, l.id))}</b> ${esc(l.unit)}</span></div>`).join("")}
      ${(p.none || []).length ? `<div class="note warn">لم يتوفر: ${(p.lines || []).filter(l => p.none.includes(l.id)).map(l => esc(l.name)).join("، ")}</div>` : ""}
      ${flRead() ? "" : blind ? `<button class="btn fl-big fl-ok" type="button" data-weigh="${p.id}">تأكيد ما وصل</button>` : `<button class="btn fl-big fl-ok" type="button" data-full="${p.id}">نعم، وصلت كاملة</button><button class="btn ghost fl-2" type="button" data-part="${p.id}">يوجد نقص، أكتب ما وصل</button>`}</div>`; }).join("");
}
function flArriveBind(el){
  const get = id => flAll().find(x => x.id === id);
  el.querySelectorAll("[data-full]").forEach(b => b.onclick = async () => { const p = get(b.dataset.full); if (!p) return; b.disabled = true;
    const q = Object.fromEntries(flOkLines(p).filter(l => flBought(p, l.id)).map(l => [l.id, flQty(flBought(p, l.id))]));
    if (!(await flPatch(p, {recv:flSign({full:true, q})}, "أكد وصول البضاعة كاملة", "تم تأكيد الوصول"))) b.disabled = false; });
  el.querySelectorAll("[data-part]").forEach(b => b.onclick = () => flPart(b.dataset.part));
  el.querySelectorAll("[data-rq]").forEach(i => i.oninput = () => { const [a, l] = i.dataset.rq.split(":"); S.flR = S.flR || {}; (S.flR[a] = S.flR[a] || {})[l] = i.value; });
  el.querySelectorAll("[data-weigh]").forEach(b => b.onclick = async () => { const p = get(b.dataset.weigh); if (!p) return; const L = flOkLines(p).filter(l => flBought(p, l.id)), R = (S.flR || {})[p.id] || {}, q = {};
    for (const l of L){ if (!String(R[l.id] || "").trim()){ toast(`اكتب ما وصل من «${l.name}»، أو 0 إن لم يصل`); const x = el.querySelector(`[data-rq="${p.id}:${l.id}"]`); if (x) x.focus(); return; } q[l.id] = flQty(R[l.id]); }
    const full = L.every(l => Math.abs(q[l.id] - flBought(p, l.id)) < 1e-6); b.disabled = true;
    if (await flPatch(p, {recv:flSign({full, q, blind:true})}, "وزن البضاعة وأكد ما وصل", "تم تأكيد ما وصل")){ delete S.flR[p.id]; flDraw(true); } else b.disabled = false; });
}

/* ================= شراء مباشر =================
   Bought without a request: what the operations officer buys from fixed suppliers (chicken, meat), an urgent need of the buyer,
   the branch manager's small cash purchases. One bill, sent straight to the arrival check and the accountant. */
const FL_SUPS = {approver:[["الجواد للدواجن",["k33"],"تحويل بنكي"],["ملحمة الريان",["k34","k35"],"تحويل بنكي"]], buyer:[["العنود",["k1"],""],["الخير للخضار",["k3","k4"],"كاش"],["السلطان",["k2"],"كاش"]], branch:[["عتاد الخليج",["k36"],"كاش"],["نون توب",[],"كاش"],["تموينات فاطمه",["k6"],"كاش"]]};
const FL_DIR = "acc-flow-direct";
function flDir(){ if (S.flDir === undefined){ let d = null; try { d = JSON.parse(localStorage.getItem(FL_DIR) || "null"); } catch(e){} S.flDir = d && d.uid === S.uid ? {...d, files:[]} : null; } return S.flDir; }
const flDirKeep = () => { try { if (S.flDir){ const {files, ...d} = S.flDir; localStorage.setItem(FL_DIR, JSON.stringify(d)); } else localStorage.removeItem(FL_DIR); } catch(e){} };
const flDirClose = () => { if (S.flDir) (S.flDir.files || []).forEach(x => URL.revokeObjectURL(x.url)); S.flDir = null; flDirKeep(); flDraw(true); scrollTo({top:0}); };
const flDirRow = x => ({id:flId(), ...(x.hand || !x.id ? {} : {cat:x.id}), ing:x.ing || "", f:x.f || 1, name:x.name, unit:x.unit, q:"", u:""});
const flDirL = () => ((S.flDir || {}).rows || []).map(x => ({id:x.id, name:x.name, q:x.q, u:x.u, a:flAmt(x.q, x.u)})).filter(x => x.a > 0);
const flDirSum = () => flRowSum(flDirL()), flDirDue = () => flDue(flDirL(), (S.flDir || {}).paper);
/* the supplier's usual items: the fixed ones, then what was bought from him directly before */
function flSupItems(sup, role){
  const C = flItems(), k = flKey(sup), fix = (Object.values(FL_SUPS).flat().find(x => flKey(x[0]) === k) || [])[1] || [], out = fix.map(id => C.find(c => c.id === id)).filter(Boolean), has = new Set(out.map(x => flKey(x.name)));
  flAll().filter(p => p.direct && p.stage !== "cancelled" && (p.bills || []).some(b => flKey(b.supplier) === k)).sort((a, b) => n(b.no) - n(a.no)).slice(0, 8).forEach(p => p.lines.forEach(l => { if (!has.has(flKey(l.name))){ has.add(flKey(l.name)); out.push(C.find(c => c.id === l.cat) || {name:l.name, unit:l.unit, ing:l.ing, f:l.f}); } }));
  return out.slice(0, 8);
}
function flSupChips(role){
  const S0 = (FL_SUPS[role] || []).map(x => x[0]), c = new Map(); flAll().filter(p => p.direct && (p.askRole || "") === role && p.stage !== "cancelled").forEach(p => (p.bills || []).forEach(b => c.set(b.supplier, (c.get(b.supplier) || 0) + 1)));
  return [...new Set([...S0, ...[...c].sort((a, b) => b[1] - a[1]).map(x => x[0])])].slice(0, 8);
}
const flDirBtn = r => flRead() ? "" : `<button class="btn ghost fl-2 fl-db" type="button" data-dir="${r}">${r === "approver" ? "شراء مباشر (دجاج، لحم…)" : r === "buyer" ? "شراء عاجل دون طلب" : "شراء مباشر (غاز، بقالة…)"}</button>`;
const flDirBack = r => flMineBack(r).map(p => `<div class="card fl-c fl-hot">${flHead(p, `شراء مباشر من ${esc(((p.bills || [])[0] || {}).supplier || "")} · <span class="num">${fmt(flSum(p))}</span>`)}${flBack(p)}${flRead() ? "" : `<button class="btn fl-2" type="button" data-dfix="${p.id}">تصحيح وإعادة إرسال</button><button class="btn ghost fl-2" type="button" data-dcan="${p.id}">إلغاء العملية</button>`}</div>`).join("");
function flDirTop(el, r){
  el.querySelectorAll("[data-dir]").forEach(b => b.onclick = () => { S.flDir = {uid:S.uid, role:r, sup:"", rows:[], pay:{m:"", s:{}, who:""}, note:"", paper:"", files:[]}; flDirKeep(); flDraw(true); scrollTo({top:0}); });
  el.querySelectorAll("[data-dfix]").forEach(b => b.onclick = () => { const p = flAll().find(x => x.id === b.dataset.dfix), B0 = p && p.bills[0]; if (!B0) return;
    S.flDir = {uid:S.uid, role:r, edit:p.id, bid:B0.id, att:n(B0.att), sup:B0.supplier, note:p.note || "", paper:String(flBillSum(B0)), files:[], pay:{m:B0.pay || "", who:B0.who || "", s:Object.fromEntries((B0.pays || []).map(x => [(FL_PS.find(z => z[1] === x.m) || [])[0], String(x.a)]))},
      rows:p.lines.map(l => { const z = B0.lines.find(x => x.l === l.id) || {}; return {...l, q:flQ(z.q), u:flUnitP(z)}; })}; flDirKeep(); flDraw(true); scrollTo({top:0}); });
  el.querySelectorAll("[data-dcan]").forEach(b => armDelete(b, async () => { const p = flAll().find(x => x.id === b.dataset.dcan); if (p && await flPatch(p, {stage:"cancelled"}, "ألغى الشراء المباشر", "أُلغيت العملية")) flDraw(true); }, "اضغط مرة أخرى لتأكيد الإلغاء"));
}
function flDirect(r){
  const d = S.flDir, sum = flDirSum(), p0 = d.edit ? flAll().find(p => p.id === d.edit) : null;
  if (d.edit && (!p0 || p0.stage !== "buy")){ S.flDir = null; flDirKeep(); return (r === "branch" ? flBranch : r === "approver" ? flApprover : flBuyer)(); }
  const html = `<div class="card fl-c"><div class="fl-h"><div><h3>${d.edit ? `تصحيح الشراء رقم <span class="num">${esc(String(p0.no))}</span>` : r === "buyer" ? "شراء عاجل دون طلب" : "شراء مباشر"}</h3><div class="small muted">فاتورة واحدة من مورد واحد</div></div><button class="btn ghost sm" type="button" id="fd_x">رجوع</button></div>${p0 ? flBack(p0) : ""}
    <div class="fl-chips">${flSupChips(r).map(x => `<button type="button" data-dsup="${esc(x)}" class="${flKey(x) === flKey(d.sup) ? "on" : ""}">${esc(x)}</button>`).join("")}</div>
    <label>المورد<input id="fd_s" list="fl_sups" maxlength="60" autocomplete="off" value="${esc(d.sup)}"></label>
    ${d.rows.map(x => `<div class="fl-it"><div class="fl-l"><b>${esc(x.name)}</b><button class="btn ghost sm" type="button" data-ddel="${x.id}" aria-label="حذف ${esc(x.name)}">حذف</button></div>
      <div class="fl-two2"><label>${/كجم/.test(x.unit) ? "الوزن" : "الكمية"} (${esc(x.unit)})<input data-dq="${x.id}" inputmode="decimal" autocomplete="off" value="${esc(x.q)}"></label><label>${flPriceL(x.unit)}<input data-da="${x.id}" inputmode="decimal" autocomplete="off" value="${esc(x.u || "")}"></label></div><div class="fl-calc" data-dc="${x.id}">${flCalc(x.q, x.u)}</div></div>`).join("")}
    <button class="btn ghost fl-2" type="button" id="fd_add">+ إضافة صنف</button>
    ${flPaperHtml("D", flDirL(), d.paper)}
    ${flPayHtml("D", flPayObj("D"), flDirDue())}
    <label class="btn ghost fl-2 fl-ph" for="fd_ph">${d.files.length + n(d.att) ? `الصور المرفقة: <span class="num">${d.files.length + n(d.att)}</span> · إضافة صورة` : "صوّر الفاتورة"}</label><input id="fd_ph" type="file" accept="image/*" multiple hidden>
    ${d.files.length ? `<div class="fl-th">${d.files.map((f, i) => `<button type="button" data-dfx="${i}" aria-label="حذف الصورة"><img src="${f.url}" alt=""><span>×</span></button>`).join("")}</div>` : ""}
    <input id="fd_n" maxlength="200" placeholder="ملاحظة (اختياري)" aria-label="ملاحظة" autocomplete="off" value="${esc(d.note)}">
    <div class="fl-foot fl-stick"><div class="fl-l"><span>المجموع</span><b class="num fl-tot" id="fd_t">${fmt(sum)}</b></div><button class="btn fl-big" type="button" id="fd_go">${d.arm ? "بدون صورة؟ اضغط مرة أخرى" : "إرسال"}</button></div></div>
    <datalist id="fl_sups">${(S.suppliers || []).map(s => `<option value="${esc(s.name)}">`).join("")}</datalist>`;
  return [html, el => {
    const row = id => d.rows.find(x => x.id === id), tot = () => { $("#fd_t").textContent = fmt(flDirSum()); const l = el.querySelector('[data-pl="D"]'); if (l) l.textContent = flPayLeft(d.pay, flDirDue()); flPaperShow(el, "D", flDirL(), d.paper); }, calc = id => { const c = el.querySelector(`[data-dc="${id}"]`), x = row(id); if (c && x) c.innerHTML = flCalc(x.q, x.u); };
    const pick = v => { d.sup = v; const L = flSupItems(v, r), f = Object.values(FL_SUPS).flat().find(x => flKey(x[0]) === flKey(v)); if (!d.rows.some(x => String(x.q).trim() || String(x.u || "").trim()) && L.length) d.rows = L.map(flDirRow); if (f && f[2] && !d.pay.m) d.pay.m = f[2]; flDirKeep(); };
    $("#fd_x").onclick = () => { if ((d.files.length || d.rows.some(x => String(x.u || "").trim())) && !d.leave){ d.leave = 1; toast("اضغط «رجوع» مرة أخرى لترك ما كتبته"); setTimeout(() => { d.leave = 0; }, 4000); return; } flDirClose(); };
    el.querySelectorAll("[data-dsup]").forEach(b => b.onclick = () => { d.pay.m = d.pay.m && d.rows.some(x => x.u) ? d.pay.m : ""; pick(b.dataset.dsup); flDraw(true); });
    $("#fd_s").oninput = e => { d.sup = e.target.value; flDirKeep(); }; $("#fd_s").onchange = e => { pick(normName(e.target.value)); setTimeout(() => flDraw(), 30); };
    el.querySelectorAll("[data-dq]").forEach(i => { i.onfocus = () => i.select(); i.oninput = () => { row(i.dataset.dq).q = i.value; calc(i.dataset.dq); tot(); flDirKeep(); }; });
    el.querySelectorAll("[data-da]").forEach(i => { i.onfocus = () => i.select(); i.oninput = () => { row(i.dataset.da).u = i.value; calc(i.dataset.da); tot(); flDirKeep(); }; });
    el.querySelectorAll("[data-pt]").forEach(i => { i.onfocus = () => i.select(); i.oninput = () => { d.paper = i.value; i.classList.remove("fl-bad"); tot(); flDirKeep(); }; });
    el.querySelectorAll("[data-ddel]").forEach(b => b.onclick = () => { d.rows = d.rows.filter(x => x.id !== b.dataset.ddel); flDirKeep(); flDraw(true); });
    $("#fd_add").onclick = () => flAddItem(x => { d.rows.push({...flDirRow(x.known || {...x, id:""}), q:flQ(x.q)}); flDirKeep(); });
    flPayBind(el, () => flDirDue(), flDirKeep);
    $("#fd_ph").onchange = e => { d.arm = 0; for (const f of e.target.files) d.files.push({f, url:URL.createObjectURL(f)}); flDraw(true); };
    el.querySelectorAll("[data-dfx]").forEach(b => b.onclick = () => { const x = d.files.splice(+b.dataset.dfx, 1)[0]; if (x) URL.revokeObjectURL(x.url); flDraw(true); });
    $("#fd_n").oninput = e => { d.note = e.target.value; flDirKeep(); };
    $("#fd_go").onclick = async () => { if (flBusy || S.flSending) return;
      const L = d.rows.filter(x => String(x.q).trim() || String(x.u || "").trim()), sup = normName(d.sup);
      if (!sup){ toast("اكتب اسم المورد"); $("#fd_s").focus(); return; }
      if (!L.length){ toast("اكتب صنفاً واحداً على الأقل بكميته وسعره"); return; }
      const bad = L.find(x => !(flAmt(x.q, x.u) > 0)); if (bad){ toast(`أكمل ${flQty(bad.q) ? "سعر" : "كمية"} «${bad.name}»`); return; }
      if (!flPaperOk(el, "D", flDirL(), d.paper)) return;
      const pay = flPayRead(d.pay, flDirDue()); if (!pay) return;
      if (!d.files.length && !n(d.att) && !d.arm){ d.arm = 1; flDraw(true); setTimeout(() => { if (d.arm){ d.arm = 0; flDraw(); } }, 7000); return; }
      if (navigator.onLine === false){ toast("لا يوجد اتصال بالإنترنت — لم يُرسل شيء. ما كتبته محفوظ على الشاشة."); return; }
      const b = $("#fd_go"); S.flSending = true; b.disabled = true; b.textContent = "جارٍ الإرسال…"; let ok = false;
      try {
        /* the ids are kept with the draft: pressing again after a cut connection sends the same purchase, never a second one */
        d.pid = d.edit || d.pid || S.db.collection("buyFlow").doc().id; d.bid = d.bid || flId(); flDirKeep();
        try { for (const x of d.files) if (!x.done){ await storeAttachment(`buyFlow/${d.pid}/${d.bid}`, x.f); x.done = true; } } catch(e){ toast("تعذّر رفع الصورة. أعد المحاولة."); return; }
        const lines = L.map(x => ({id:x.id, ...(x.cat ? {cat:x.cat} : {}), ing:x.ing || "", f:x.f || 1, name:x.name, unit:x.unit, ask:flQty(x.q), ok:flQty(x.q)}));
        const bills = [{id:d.bid, supplier:sup, att:n(d.att) + d.files.length, no:"", category:"", invId:"", ...pay, lines:flBillLines(flDirL(), d.paper)}], me = flSign(), bought = {...me, emp:S.canEdit ? "" : teamBuyer()};
        if (!d.edit && flAll().some(p => p.id === d.pid)) ok = true;   /* the first press had arrived after all */
        else if (d.edit) ok = await flPatch(p0, {lines, bills, bought, recv:null, back:null, stage:"acct"}, "صحّح الشراء وأعاد إرساله", "أُرسل، وينتظر تأكيد الوصول");
        else { const no = Math.max(0, ...(S.raw.buyFlow || []).map(p => n(p.no))) + 1;
          ok = await write(() => S.db.doc("buyFlow/" + d.pid).set({no, date:today(), direct:true, askRole:r, recvBy:r === "branch" ? "approver" : "branch", stage:"acct", lines, note:d.note.trim(), bills, none:[], asked:me, okd:null, bought, recv:null, posted:null, back:null, log:flLog(null, "سجّل شراءً مباشراً من " + sup), deleted:false, ...stamp()}), "أُرسل، وينتظر تأكيد الوصول"); }
      } finally { S.flSending = false; if (ok) flDirClose(); else flDraw(true); } };
  }];
}

/* ================= 1 · مدير الفرع: الطلب، والوصول ================= */
const FL_DRAFT = "acc-flow-draft";
function flDraft(){
  if (!S.flD){ let d = null; try { d = JSON.parse(localStorage.getItem(FL_DRAFT) || "null"); } catch(e){} S.flD = d && d.uid === S.uid && d.q ? d : {uid:S.uid, q:{}, extra:[], note:""}; }
  return S.flD;
}
const flKeep = () => { try { localStorage.setItem(FL_DRAFT, JSON.stringify(S.flD)); } catch(e){} };
const flClear = () => { S.flD = {uid:S.uid, q:{}, extra:[], note:"", edit:null}; flKeep(); };
const flDraftLines = D => { const id = k => (D.ids || {})[k] || flId();
  return [...D.extra.filter(x => n(D.q[x.id]) > 0).map(x => ({id:x.id, ing:x.ing || "", f:1, name:x.name, unit:x.unit, ask:flQty(D.q[x.id]), ok:flQty(D.q[x.id])})),
    ...flItems().filter(x => n(D.q[x.id]) > 0).map(x => ({id:id(x.id), ...(x.hand ? {} : {cat:x.id}), ing:x.ing || "", f:x.f || 1, name:x.name, unit:x.unit, ask:flQty(D.q[x.id]), ok:flQty(D.q[x.id])}))]; };
const flSendL = c => `إرسال للاعتماد${!c ? "" : c === 1 ? " · صنف واحد" : c === 2 ? " · صنفان" : ` · <span class="num">${c}</span> ${c > 10 ? "صنفاً" : "أصناف"}`}`;
/* what is chosen so far, beside the button, so the request is read over without going back up the list */
const flSelL = (rows, D) => { const L = rows.filter(x => n(D.q[x.id]) > 0); return L.length ? "المختار: " + L.map(x => `${esc(x.name)} <b class="num">${flQ(D.q[x.id])}</b>`).join(" · ") : ""; };
function flBranch(){
  const D = flDraft(), back = flAll().filter(p => p.stage === "ask"), open = flAll().filter(p => (["review", "buy"].includes(p.stage) && !flMineBack("branch").includes(p)) || (p.stage === "acct" && (p.recv || flConfirms(p) !== "branch"))).sort((a, b) => n(b.no) - n(a.no));
  if (D.edit && !back.some(p => p.id === D.edit)) D.edit = null;
  const edit = D.edit ? back.find(p => p.id === D.edit) : null, G = flItems(), key = flKey, f = key(S.flFind || ""), H = D.hand = D.hand || {n:"", q:"", u:"حبة"};
  const rows = [...D.extra.map(x => ({id:x.id, name:x.name, unit:x.unit})), ...G], shown = f ? rows.filter(x => key(x.name).includes(f)) : rows, cnt = rows.filter(x => n(D.q[x.id]) > 0).length;
  const html = `${flArriveHtml("branch")}${flDirBack("branch")}
    ${back.filter(p => !edit || p.id !== edit.id).map(p => `<div class="card fl-c fl-hot">${flHead(p, flTime(flAt(p)))}${flBack(p)}<div>${flNames(p.lines || [])}</div>${flRead() ? "" : `<button class="btn fl-2" type="button" data-edit="${p.id}">تعديل وإعادة إرسال</button><button class="btn ghost fl-2" type="button" data-cancel="${p.id}">إلغاء الطلب</button>`}</div>`).join("")}
    ${edit ? "" : flDirBtn("branch")}
    ${flRead() ? "" : `<div class="card fl-c"><div class="fl-h"><div><h3>${edit ? `تعديل الطلب رقم <span class="num">${esc(String(edit.no))}</span>` : "طلب جديد"}</h3><div class="small muted">اكتب صنفاً، أو حدّد الكمية من القائمة</div></div>${S.canEdit ? `<button class="btn ghost sm" type="button" id="fl_list">قائمة الأصناف</button>` : ""}</div>${edit ? flBack(edit) : ""}
      <form id="fl_hand" class="fl-hand"><input id="fh_n" maxlength="60" placeholder="اكتب اسم صنف" aria-label="اسم الصنف" autocomplete="off" value="${esc(H.n)}"><input id="fh_q" inputmode="decimal" placeholder="الكمية" aria-label="الكمية" autocomplete="off" value="${esc(H.q)}"><select id="fh_u" aria-label="الوحدة">${flUnitOpts(H.u)}</select><button class="btn" type="submit">+ إضافة</button></form>
      ${rows.length > 8 ? `<input id="fl_find" type="search" placeholder="ابحث عن صنف" aria-label="ابحث عن صنف" autocomplete="off" value="${esc(S.flFind || "")}">` : ""}
      <div id="fl_rows">${shown.map(x => `<div class="fl-r ${n(D.q[x.id]) > 0 ? "on" : ""}"><div><b>${esc(x.name)}</b><small>${esc(x.unit)}</small></div>${flStep(x.id, n(D.q[x.id]))}</div>`).join("") || `<p class="muted">لا يوجد صنف بهذا الاسم. اكتبه في الخانة أعلاه.</p>`}</div>
      <input id="fl_note" maxlength="200" placeholder="ملاحظة (اختياري)" aria-label="ملاحظة" autocomplete="off" value="${esc(D.note || "")}">
      <div class="fl-foot fl-stick ${cnt ? "" : "off"}" id="fl_bar"><div class="fl-sel" id="fl_sel">${flSelL(rows, D)}</div><button class="btn fl-big" type="button" id="fl_send" ${cnt ? "" : "disabled"}>${flSendL(cnt)}</button>${edit ? `<button class="btn ghost fl-2" type="button" id="fl_noedit">ترك التعديل</button>` : ""}</div></div>`}
    ${open.length ? `<h3 class="fl-s">طلبات جارية</h3>${open.map(p => `<div class="card fl-c fl-m"><div class="fl-l"><b>طلب <span class="num">${esc(String(p.no))}</span></b>${flChip(p)}</div><div class="small">${flNames(p.lines || [])}</div></div>`).join("")}` : ""}`;
  return [html, el => {
    flBindSteps(el, k => D.q[k], (k, v) => { D.q[k] = v; flKeep();
      /* a quantity being typed opens the send button at once, not only after leaving the box */
      const b = $("#fl_send"), c = rows.filter(x => n(D.q[x.id]) > 0).length; if (b && !flBusy){ b.disabled = !c; b.innerHTML = flSendL(c); $("#fl_sel").innerHTML = flSelL(rows, D); $("#fl_bar").classList.toggle("off", !c); } });
    if ($("#fl_find")) $("#fl_find").oninput = e => { S.flFind = e.target.value; const v = key(S.flFind.trim()); el.querySelectorAll("#fl_rows .fl-r").forEach(x => { x.hidden = !!v && !key(x.querySelector("b").textContent).includes(v); }); if (!v || !el.querySelector("#fl_rows .fl-r:not([hidden])")){ clearTimeout(flBranch.t); flBranch.t = setTimeout(() => { const c = $("#fl_find"); if (!c) return; const p = c.selectionStart; flDraw(true); const z = $("#fl_find"); if (z){ z.focus(); try { z.setSelectionRange(p, p); } catch(_){} } }, 200); } };
    if ($("#fl_note")) $("#fl_note").oninput = e => { D.note = e.target.value; flKeep(); };
    if ($("#fl_list")) $("#fl_list").onclick = flList;
    if ($("#fl_hand")){ $("#fh_n").oninput = e => { H.n = e.target.value; flKeep(); }; $("#fh_q").oninput = e => { H.q = e.target.value; flKeep(); }; $("#fh_u").onchange = e => { H.u = e.target.value; flKeep(); };
      $("#fl_hand").onsubmit = e => { e.preventDefault(); const name = normName(H.n), q = flQty(H.q); if (!name){ toast("اكتب اسم الصنف"); $("#fh_n").focus(); return; } if (!q){ toast("اكتب الكمية"); $("#fh_q").focus(); return; }
        const x = flByHand(name, H.u, q), ex = D.extra.find(z => flKey(z.name) === flKey(name));
        if (ex){ D.q[ex.id] = q; ex.unit = H.u; }
        else if (x.known){ D.q[x.known.id] = q; if (x.known.unit !== H.u) toast(`«${x.known.name}» في القائمة بوحدة ${x.known.unit}. راجع الكمية.`); }
        else { const id = flId(); D.extra.unshift({id, name:x.name, unit:x.unit, ing:x.ing}); D.q[id] = q; }
        D.hand = {n:"", q:"", u:H.u}; S.flFind = ""; flKeep(); flDraw(true); const z = $("#fh_n"); if (z) z.focus(); }; }
    if ($("#fl_noedit")) $("#fl_noedit").onclick = () => { flClear(); flDraw(true); };
    el.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => { const p = flAll().find(x => x.id === b.dataset.edit); if (!p) return; const q = {}, ids = {}, extra = [];
      (p.lines || []).forEach(l => { const g = G.find(z => l.cat ? z.id === l.cat : z.hand && flKey(z.name) === flKey(l.name) && z.unit === l.unit), k = g ? g.id : l.id; q[k] = n(l.ask); if (g) ids[g.id] = l.id; else extra.push({id:l.id, name:l.name, unit:l.unit, ing:l.ing || ""}); });
      S.flD = {uid:S.uid, q, ids, extra, note:p.note || "", edit:p.id}; flKeep(); flDraw(true); });
    el.querySelectorAll("[data-cancel]").forEach(b => armDelete(b, async () => { const p = flAll().find(x => x.id === b.dataset.cancel); if (p && await flPatch(p, {stage:"cancelled"}, "ألغى الطلب", "أُلغي الطلب")) flDraw(true); }, "اضغط مرة أخرى لتأكيد الإلغاء"));
    flArriveBind(el); flDirTop(el, "branch");
    if ($("#fl_send")) $("#fl_send").onclick = async () => { const lines = flDraftLines(D); if (!lines.length || flBusy) return; $("#fl_send").disabled = true;
      if (edit){ if (await flPatch(edit, {lines, note:D.note.trim(), stage:"review", asked:flSign(), back:null}, "عدّل الطلب وأعاد إرساله", "أُرسل للاعتماد")){ flClear(); flDraw(true); } else if ($("#fl_send")) $("#fl_send").disabled = false; return; }
      flBusy = true; let ok = false;
      try { const no = Math.max(0, ...(S.raw.buyFlow || []).map(p => n(p.no))) + 1, ref = S.db.collection("buyFlow").doc();
        ok = await write(() => ref.set({no, date:today(), stage:"review", lines, note:D.note.trim(), bills:[], none:[], asked:flSign(), okd:null, bought:null, recv:null, posted:null, back:null, log:flLog(null, "أرسل الطلب"), deleted:false, ...stamp()}), "أُرسل الطلب للاعتماد"); } finally { flBusy = false; }
      if (ok){ flClear(); S.flFind = ""; flDraw(true); scrollTo({top:0, behavior:"smooth"}); } else if ($("#fl_send")) $("#fl_send").disabled = false; };
  }];
}
function flPart(id){
  const p = flAll().find(x => x.id === id); if (!p) return; const L = flOkLines(p).filter(l => flBought(p, l.id));
  $("#sheet").innerHTML = `<form class="entry fl" id="ffp"><h3 style="margin:0">ما الذي وصل فعلاً؟</h3>
    ${L.map(l => `<div class="fl-r"><div><b>${esc(l.name)}</b><small>المشترى <span class="num">${flQ(flBought(p, l.id))}</span> ${esc(l.unit)}</small></div><input class="fl-n" data-pq="${l.id}" inputmode="decimal" autocomplete="off" aria-label="${esc(l.name)}" value="${flQ(flBought(p, l.id))}"></div>`).join("")}
    <input id="fp_n" maxlength="200" placeholder="ملاحظة (تالف، ناقص…)" aria-label="ملاحظة" autocomplete="off">
    <button class="btn fl-big" type="submit">تأكيد ما وصل</button><button class="btn ghost fl-2" type="button" id="fp_x">إغلاق</button></form>`;
  $("#modal").classList.add("open"); $("#fp_x").onclick = closeModal; document.querySelectorAll("[data-pq]").forEach(i => i.onfocus = () => i.select());
  $("#ffp").onsubmit = async e => { e.preventDefault(); const q = {}; document.querySelectorAll("[data-pq]").forEach(i => q[i.dataset.pq] = flQty(i.value));
    const full = L.every(l => Math.abs(q[l.id] - flBought(p, l.id)) < 1e-6);
    if (await flPatch(p, {recv:flSign({full, q, note:$("#fp_n").value.trim()})}, full ? "أكد وصول البضاعة كاملة" : "أكد وصول البضاعة مع نقص", "تم تأكيد ما وصل")){ closeModal(); flDraw(true); } };
}

/* ================= 2 · مسؤول التشغيل: المراجعة والاعتماد ================= */
function flApprover(){
  const W = flAll().filter(p => p.stage === "review").sort((a, b) => n(a.no) - n(b.no)), E = S.flE = S.flE || {}, run = flAll().filter(p => ["ask", "buy", "acct"].includes(p.stage)).sort((a, b) => n(b.no) - n(a.no));
  const of = p => E[p.id] && E[p.id].v === p.updatedAt ? E[p.id] : (E[p.id] = {v:p.updatedAt, q:Object.fromEntries((p.lines || []).map(l => [l.id, n(l.ok)])), extra:[]});
  const html = `${flArriveHtml("approver")}${flDirBack("approver")}${flDirBtn("approver")}${W.length ? "" : `<div class="empty card">لا توجد طلبات بانتظار اعتمادك</div>`}${W.map(p => { const e = of(p), L = [...(p.lines || []), ...e.extra]; return `<div class="card fl-c fl-hot" data-card="${p.id}">${flHead(p, `من ${esc((p.asked || {}).name || "")} · ${flTime(flAt(p))}`)}${p.note ? `<div class="note">${esc(p.note)}</div>` : ""}
      ${L.map(l => { const q = n(e.q[l.id]), ch = Math.abs(q - n(l.ask)) > 1e-6; return `<div class="fl-r"><div><b>${esc(l.name)}</b><small class="${ch ? "fl-ch" : ""}">${!n(l.ask) ? "أضفته أنت" : ch ? `${q ? "" : "لن يُشترى · "}طلب ${esc((p.asked || {}).name || "")} <span class="num">${flQ(l.ask)}</span> ${esc(l.unit)}` : esc(l.unit)}</small></div>${flStep(p.id + ":" + l.id, q, flRead())}</div>`; }).join("")}
      ${flRead() ? "" : `<button class="btn ghost fl-2" type="button" data-more="${p.id}">+ صنف آخر</button><div class="fl-two fl-stick"><button class="btn fl-big" type="button" data-okd="${p.id}">اعتماد وإرسال للشراء</button><button class="btn ghost fl-big" type="button" data-ret="${p.id}">إرجاع</button></div>`}</div>`; }).join("")}
    ${run.length ? `<h3 class="fl-s">طلبات جارية</h3>${run.map(p => `<div class="card fl-c fl-m"><div class="fl-l"><b>طلب <span class="num">${esc(String(p.no))}</span></b>${flChip(p)}</div><div class="small">${flNames(flOkLines(p))}</div>${(p.none || []).length ? `<div class="small fl-ch">لم يتوفر: ${(p.lines || []).filter(l => p.none.includes(l.id)).map(l => esc(l.name)).join("، ")}</div>` : ""}</div>`).join("")}` : ""}`;
  return [html, el => {
    flBindSteps(el, k => { const [a, b] = k.split(":"); return E[a].q[b]; }, (k, v) => { const [a, b] = k.split(":"); E[a].q[b] = v; });
    flArriveBind(el); flDirTop(el, "approver");
    const get = id => flAll().find(x => x.id === id);
    el.querySelectorAll("[data-more]").forEach(b => b.onclick = () => flAddItem(x => { const e = E[b.dataset.more], p = get(b.dataset.more); if (!e || !p) return; const z = x.known || x, ex = [...p.lines, ...e.extra].find(l => flKey(l.name) === flKey(z.name)); if (ex){ e.q[ex.id] = x.q; return; } const id = flId(); e.extra.push({id, ...(x.known && !z.hand ? {cat:z.id} : {}), ing:z.ing || "", f:z.f || 1, name:z.name, unit:z.unit, ask:0}); e.q[id] = x.q; }));
    el.querySelectorAll("[data-ret]").forEach(b => b.onclick = () => { const p = get(b.dataset.ret); if (p) flReturn(p, "ask", "أرجع الطلب لمدير الفرع", "أُرجع الطلب"); });
    el.querySelectorAll("[data-okd]").forEach(b => b.onclick = async () => { const p = get(b.dataset.okd), e = E[b.dataset.okd]; if (!p || !e) return;
      const lines = [...p.lines, ...e.extra].map(l => ({...l, ok:flQty(e.q[l.id])})); if (!lines.some(l => l.ok > 0)){ toast("كل الكميات صفر. استخدم «إرجاع» بدلاً من الاعتماد."); return; }
      const ch = lines.filter(l => Math.abs(l.ok - n(l.ask)) > 1e-6).length; b.disabled = true;
      if (await flPatch(p, {lines, stage:"buy", okd:flSign(), back:null}, ch ? `اعتمد الطلب بعد تعديل ${ch} من الأصناف` : "اعتمد الطلب كما هو", "اعتُمد الطلب وأُرسل للشراء")){ delete E[p.id]; flDraw(true); } else b.disabled = false; });
  }];
}

/* ================= 3 · مسؤول المشتريات: الشراء والفواتير ================= */
/* what the buyer typed and did not send yet stays on his phone (the shops are far apart, and a phone may close the page) */
const FL_BUY = "acc-flow-buy";
const flBuyLoad = () => { try { const d = JSON.parse(localStorage.getItem(FL_BUY) || "null"); return d && d.uid === S.uid ? d.b || {} : {}; } catch(e){ return {}; } };
const flBuyKeep = () => { const b = {}; flAll().filter(p => p.stage === "buy" && (S.flB || {})[p.id]).forEach(p => { const {q, u, paper, sup, pay} = S.flB[p.id]; b[p.id] = {q, u, paper, sup, pay}; }); try { localStorage.setItem(FL_BUY, JSON.stringify({uid:S.uid, b})); } catch(e){} };
/* work on this page not saved yet: the program does not refresh itself over it (pro.js) */
function flDirty(){
  if (S.view !== "flow") return false; const st = id => (flAll().find(p => p.id === id) || {}).stage;
  return flBusy || !!S.flPosting || !!S.flSending || !!(S.flDir && ((S.flDir.files || []).length || (S.flDir.rows || []).some(x => String(x.u || "").trim()))) || Object.entries(S.flB || {}).some(([id, d]) => st(id) === "buy" && ((d.files || []).length || Object.values(d.u || {}).some(v => String(v).trim())))
    || Object.entries(S.flA || {}).some(([id, d]) => st(id) === "acct" && (Object.values(d.ok).some(Boolean) || Object.values(d.no).some(Boolean)))
    || Object.entries(S.flE || {}).some(([id, e]) => { const p = flAll().find(x => x.id === id); return p && p.stage === "review" && ((e.extra || []).length || (p.lines || []).some(l => Math.abs(n(e.q[l.id]) - n(l.ok)) > 1e-6)); });
}
/* the open boxes of a request: the items with a price */
const flBuyL = p => { const d = S.flB[p.id]; return flLeft(p).map(l => { const q = d.q[l.id] != null ? d.q[l.id] : flQ(l.ok), u = (d.u = d.u || {})[l.id]; return {id:l.id, name:l.name, q, u, a:flAmt(q, u)}; }).filter(x => x.a > 0); };
function flBuyer(){
  const W = flAll().filter(p => p.stage === "buy" && !p.direct).sort((a, b) => n(a.no) - n(b.no)), B = S.flB = S.flB || {}, sent = flAll().filter(p => p.stage === "acct" || (p.stage === "done" && (p.date || "") >= addDays(today(), -7))).sort((a, b) => n(b.no) - n(a.no)).slice(0, 10);
  const of = p => B[p.id] || (B[p.id] = {q:{}, u:{}, paper:"", sup:"", ...(flBuyLoad()[p.id] || {}), files:[]});
  const html = `${flDirBack("buyer")}${W.length ? "" : `<div class="empty card">لا توجد طلبات للشراء الآن</div>`}${W.map(p => { const d = of(p), left = flLeft(p), none = (p.lines || []).filter(l => (p.none || []).includes(l.id)), BL = flBuyL(p), sum = flRowSum(BL), all = r2(flSum(p) + sum);
      return `<div class="card fl-c fl-hot">${flHead(p, `اعتمده ${esc((p.okd || {}).name || "")} · ${flTime((p.okd || {}).at)}`)}${flBack(p)}${p.note ? `<div class="note">${esc(p.note)}</div>` : ""}
      ${(p.bills || []).map((b, i) => `<div class="fl-b"><div class="fl-l"><b>الفاتورة <span class="num">${i + 1}</span> · ${esc(b.supplier)}</b><b class="num">${fmt(flBillSum(b))}</b></div><div>${b.lines.map(l => { const x = p.lines.find(z => z.id === l.l) || {}; return `${esc(x.name || "")} <span class="num">${flQ(l.q)}</span>`; }).join(" · ")}</div><div class="fl-l"><span class="small">${flPayText(b)}${b.pay ? " · " : ""}${n(b.att) ? "الصورة مرفقة" : "بدون صورة"}</span>${flRead() ? "" : `<button class="btn ghost sm" type="button" data-bdel="${p.id}:${b.id}">حذف وإعادة الإدخال</button>`}</div></div>`).join("")}
      ${left.length && !flRead() ? `<div class="fl-n1">${flOkLines(p).length > 1 ? `<div class="note">${(p.bills || []).length ? "الباقي من هذا الطلب: اكتب المحل التالي وأسعار ما اشتريته منه." : "اشتريت من أكثر من محل؟ اكتب أسعار هذا المحل فقط، ثم اضغط «حفظ هذه الفاتورة»."}</div>` : ""}<label>المحل أو المورد<input data-sup="${p.id}" list="fl_sups" maxlength="60" autocomplete="off" value="${esc(d.sup)}"></label>
        ${left.map(l => `<div class="fl-it"><div class="fl-l"><div><b>${esc(l.name)}</b> <small>المعتمد <span class="num">${flQ(l.ok)}</span> ${esc(l.unit)}</small></div><button class="btn ghost sm" type="button" data-none="${p.id}:${l.id}">لم يتوفر</button></div>
          <div class="fl-two2"><label>اشتريت (${esc(l.unit)})<input data-bq="${p.id}:${l.id}" inputmode="decimal" autocomplete="off" value="${esc(d.q[l.id] != null ? d.q[l.id] : flQ(l.ok))}"></label><label>${flPriceL(l.unit)}<input data-ba="${p.id}:${l.id}" inputmode="decimal" autocomplete="off" value="${esc(d.u[l.id] || "")}"></label></div><div class="fl-calc" data-bc="${p.id}:${l.id}">${flCalc(d.q[l.id] != null ? d.q[l.id] : flQ(l.ok), d.u[l.id])}</div></div>`).join("")}
        ${flPaperHtml(p.id, BL, d.paper)}
        ${flPayHtml("B|" + p.id, flPayObj("B|" + p.id), flDue(BL, d.paper))}
        <label class="btn ghost fl-2 fl-ph" for="fl_ph_${p.id}">${d.files.length ? `الصور المرفقة: <span class="num">${d.files.length}</span> · إضافة صورة` : "صوّر الفاتورة"}</label><input id="fl_ph_${p.id}" data-ph="${p.id}" type="file" accept="image/*" multiple hidden>
        ${d.files.length ? `<div class="fl-th">${d.files.map((f, i) => `<button type="button" data-phx="${p.id}:${i}" aria-label="حذف الصورة"><img src="${f.url}" alt=""><span>×</span></button>`).join("")}</div>` : ""}
        ${left.length > 1 ? `<button class="btn ghost fl-2" type="button" data-bsave="${p.id}">${d.arm === "save" ? "بدون صورة؟ اضغط مرة أخرى للمتابعة" : "حفظ هذه الفاتورة، والباقي من محل آخر"}</button>` : ""}</div>` : ""}
      ${none.map(l => `<div class="fl-l fl-no"><span><b>${esc(l.name)}</b> · لم يتوفر</span>${flRead() ? "" : `<button class="btn ghost sm" type="button" data-unnone="${p.id}:${l.id}">تراجع</button>`}</div>`).join("")}
      <div class="fl-foot fl-stick"><div class="fl-l"><span>المجموع</span><b class="num fl-tot" data-tot="${p.id}">${fmt(all)}</b></div>${flRead() ? "" : `<button class="btn fl-big" type="button" data-bsend="${p.id}">${d.arm === "send" ? "بدون صورة؟ اضغط مرة أخرى" : "تم الشراء · إرسال"}</button>`}</div></div>`; }).join("")}
    ${flDirBtn("buyer")}
    <datalist id="fl_sups">${(S.suppliers || []).map(s => `<option value="${esc(s.name)}">`).join("")}</datalist>
    ${sent.length ? `<h3 class="fl-s">أرسلتها للمحاسب</h3>${sent.map(p => `<div class="card fl-c fl-m"><div class="fl-l"><b>طلب <span class="num">${esc(String(p.no))}</span> · <span class="num">${fmt(flSum(p))}</span></b>${flChip(p)}</div></div>`).join("")}` : ""}`;
  return [html, el => {
    const two = v => v.split(":"), get = id => flAll().find(x => x.id === id);
    const open = id => { const p = get(id); return p ? flDue(flBuyL(p), B[id].paper) : 0; };
    const calc = k => { const [a, l] = two(k), p = get(a), c = el.querySelector(`[data-bc="${k}"]`), x = p && p.lines.find(z => z.id === l); if (c && x) c.innerHTML = flCalc(B[a].q[l] != null ? B[a].q[l] : flQ(x.ok), B[a].u[l]); };
    flDirTop(el, "buyer"); flPayBind(el, k => open(k.split("|")[1]), flBuyKeep);
    const tot = id => { const pl = el.querySelector(`[data-pl="B|${id}"]`); if (pl) pl.textContent = flPayLeft(B[id].pay, open(id)); const p = get(id), t = el.querySelector(`[data-tot="${id}"]`); if (p && t) t.textContent = fmt(r2(flSum(p) + flRowSum(flBuyL(p)))); if (p) flPaperShow(el, id, flBuyL(p), B[id].paper); };
    el.querySelectorAll("[data-pt]").forEach(i => { i.onfocus = () => i.select(); i.oninput = () => { B[i.dataset.pt].paper = i.value; i.classList.remove("fl-bad"); tot(i.dataset.pt); flBuyKeep(); }; });
    el.querySelectorAll("[data-sup]").forEach(i => i.oninput = () => { B[i.dataset.sup].sup = i.value; flBuyKeep(); });
    el.querySelectorAll("[data-bq]").forEach(i => { i.onfocus = () => i.select(); i.oninput = () => { const [a, b] = two(i.dataset.bq); B[a].q[b] = i.value; calc(i.dataset.bq); tot(a); flBuyKeep(); }; });
    el.querySelectorAll("[data-ba]").forEach(i => { i.onfocus = () => i.select(); i.oninput = () => { const [a, b] = two(i.dataset.ba); B[a].u[b] = i.value; i.classList.remove("fl-bad"); calc(i.dataset.ba); tot(a); flBuyKeep(); };
      i.onchange = async () => { const [a, l] = two(i.dataset.ba), v = i.value.trim(), p = get(a); if (!v || !p || flNum(v)) return;
        B[a].u[l] = ""; i.value = ""; flBuyKeep(); calc(i.dataset.ba); tot(a);
        if (/توفر|متوفر|يوجد|موجود/.test(v)){ if (await flPatch(p, {none:[...(p.none || []), l]}, "لم يتوفر: " + ((p.lines.find(x => x.id === l) || {}).name || ""), "سُجّل أن الصنف لم يتوفر")) flDraw(true); }
        else toast("اكتب السعر بالأرقام"); }; });
    el.querySelectorAll("[data-ph]").forEach(i => i.onchange = () => { B[i.dataset.ph].arm = ""; for (const f of i.files) B[i.dataset.ph].files.push({f, url:URL.createObjectURL(f)}); i.value = ""; flDraw(true); });
    el.querySelectorAll("[data-phx]").forEach(b => b.onclick = () => { const [a, i] = two(b.dataset.phx), x = B[a].files.splice(+i, 1)[0]; if (x) URL.revokeObjectURL(x.url); flDraw(true); });
    el.querySelectorAll("[data-none]").forEach(b => b.onclick = async () => { const [a, l] = two(b.dataset.none), p = get(a); if (p && await flPatch(p, {none:[...(p.none || []), l]}, "لم يتوفر: " + ((p.lines.find(x => x.id === l) || {}).name || ""))) flDraw(true); });
    el.querySelectorAll("[data-unnone]").forEach(b => b.onclick = async () => { const [a, l] = two(b.dataset.unnone), p = get(a); if (p && await flPatch(p, {none:(p.none || []).filter(x => x !== l)}, "تراجع عن «لم يتوفر»")) flDraw(true); });
    el.querySelectorAll("[data-bdel]").forEach(b => armDelete(b, async () => { const [a, bid] = two(b.dataset.bdel), p = get(a), x = p && p.bills.find(z => z.id === bid); if (!x) return;
      if (await flPatch(p, {bills:p.bills.filter(z => z.id !== bid)}, "حذف فاتورة " + x.supplier + " لإعادة إدخالها")){ B[a].sup = x.supplier; B[a].pay = {m:x.pay || "", who:x.who || "", s:Object.fromEntries((x.pays || []).map(z => [(FL_PS.find(y => y[1] === z.m) || [])[0], String(z.a)]))}; x.lines.forEach(l => { B[a].q[l.l] = flQ(l.q); B[a].u[l.l] = flUnitP(l); }); B[a].paper = String(flBillSum(x)); flBuyKeep(); flDraw(true); } }, "اضغط مرة أخرى للحذف"));
    /* the open boxes as one bill: the items with an amount */
    const take = (p, whole) => { const d = B[p.id], L = flLeft(p), filled = L.filter(l => flNum(d.u[l.id]) > 0), miss = L.filter(l => !(flNum(d.u[l.id]) > 0));
      if (whole && miss.length){ toast(`اكتب سعر «${miss[0].name}»، أو اضغط زر «لم يتوفر» بجانب اسمه`); miss.forEach(l => { const x = el.querySelector(`[data-ba="${p.id}:${l.id}"]`), y = el.querySelector(`[data-none="${p.id}:${l.id}"]`); if (x) x.classList.add("fl-bad"); if (y) y.classList.add("fl-bad"); });
        const x = el.querySelector(`[data-ba="${p.id}:${miss[0].id}"]`); if (x) x.scrollIntoView({behavior:"smooth", block:"center"}); return null; }
      if (!filled.length){ toast("اكتب سعر صنف واحد على الأقل"); return null; }
      const zero = filled.find(l => !flQty(d.q[l.id] != null ? d.q[l.id] : l.ok)); if (zero){ toast(`اكتب الكمية المشتراة من «${zero.name}»`); return null; }
      if (!normName(d.sup)){ toast("اكتب اسم المحل أو المورد"); const s = el.querySelector(`[data-sup="${p.id}"]`); if (s) s.focus(); return null; }
      const BL = flBuyL(p); if (!flPaperOk(el, p.id, BL, d.paper)) return null;
      const pay = flPayRead(d.pay, flDue(BL, d.paper)); if (!pay) return null;
      return {id:flId(), supplier:normName(d.sup), att:0, no:"", category:"", invId:"", ...pay, lines:flBillLines(BL, d.paper)}; };
    const photos = async (p, b) => { const F = B[p.id].files; for (const x of F){ if (!x.done){ await storeAttachment(`buyFlow/${p.id}/${b.id}`, x.f); x.done = true; } b.att++; } };
    const go = async (p, whole, btn) => { if (flBusy) return; const L = flLeft(p), d = B[p.id]; let b = null;
      if (L.length){ b = take(p, whole); if (!b) return;
        /* kept with the bill, not on the button: a redraw between the two presses must not lose the question */
        const k = whole ? "send" : "save"; if (!d.files.length && d.arm !== k){ d.arm = k; flDraw(true); setTimeout(() => { if (d.arm === k){ d.arm = ""; flDraw(); } }, 7000); return; } d.arm = ""; }
      if (navigator.onLine === false){ toast("لا يوجد اتصال بالإنترنت — لم يُرسل شيء. ما كتبته محفوظ على الشاشة."); return; }
      btn.disabled = true; btn.textContent = "جارٍ الإرسال…";
      if (b){ b.id = d.bid || (d.bid = b.id); try { await photos(p, b); } catch(e){ toast("تعذّر رفع الصورة. أعد المحاولة."); flDraw(true); return; } }
      const bills = [...(p.bills || []), ...(b ? [b] : [])], patch = {bills};
      if (whole){ const p2 = {...p, bills}, nothing = !bills.length;
        /* returned by the accountant and the quantities changed: the arrival is confirmed again */
        const same = p.recv && flOkLines(p2).every(l => Math.abs(flBought(p2, l.id) - n((p.recv.b || {})[l.id])) < 1e-6);
        Object.assign(patch, {stage: nothing ? "done" : "acct", bought:flSign({emp:S.canEdit ? "" : teamBuyer()}), back:null}, p.recv && !same ? {recv:null} : {}); }
      const ok = await flPatch(p, patch, whole ? (bills.length ? "سجّل الشراء وأرسله" : "لم يتوفر أي صنف") : "حفظ فاتورة " + b.supplier, whole ? "أُرسل للمحاسب، وينتظر تأكيد الوصول" : "حُفظت الفاتورة");
      if (ok){ d.files.forEach(x => URL.revokeObjectURL(x.url)); B[p.id] = {q:whole ? {} : d.q, u:whole ? {} : d.u, paper:"", sup:"", pay:null, files:[]}; if (b) b.lines.forEach(l => { delete B[p.id].q[l.l]; delete B[p.id].u[l.l]; }); flBuyKeep(); }
      flDraw(true); };
    el.querySelectorAll("[data-bsave]").forEach(b => b.onclick = () => { const p = get(b.dataset.bsave); if (p) go(p, false, b); });
    el.querySelectorAll("[data-bsend]").forEach(b => b.onclick = () => { const p = get(b.dataset.bsend); if (p) go(p, true, b); });
  }];
}

/* ================= 4 · المحاسب: المطابقة والتسجيل ================= */
/* the category of a bill: the supplier's own, else that of its last invoice */
function flCat(b){
  if (b.category) return b.category; const s = supplierOf(b.supplier); if (s && s.category) return s.category;
  const k = supKey(b.supplier), x = (S.invoices || []).filter(v => v.category && supKey(v.supplier || "") === k).sort((a, c) => a.date < c.date ? 1 : -1)[0]; return x ? x.category : "";
}
/* whose custody pays: the holder set on the buyer's account, matched to the custody page's own spelling */
const flHolder = p => { const nm = (p.bought || {}).emp || (p.bought || {}).name || ""; const c = custodyBalances().find(z => buyerKey(z.name) === buyerKey(nm)); return c ? c.name : ""; };
const flDay = p => { const t = (p.bought || {}).at; return t ? iso(new Date(t)) : today(); };
const flInvId = (p, b) => `bf_${p.id}_${b.id}`;
function flAcct(){
  const W = flAll().filter(p => p.stage === "acct").sort((a, b) => !!b.recv - !!a.recv || n(a.no) - n(b.no)), A = S.flA = S.flA || {}, own = custodyBalances().map(c => c.name);
  const of = p => { const v = (p.bought || {}).at || "", h = flHolder(p);
    /* bought again after a return: nothing ticked or chosen for the earlier version carries over */
    if (!A[p.id] || A[p.id].v !== v) A[p.id] = {v, ok:{}, no:(A[p.id] || {}).no || {}, cat:{}, date:{}, pay:{}, cd:{}}; const d = A[p.id];
    (p.bills || []).forEach(b => { if (!d.pay[b.id]) d.pay[b.id] = {m:b.pay || "", who:own.find(w => buyerKey(w) === buyerKey(b.who)) || h, s:Object.fromEntries((b.pays || []).map(x => [(FL_PS.find(z => z[1] === x.m) || [])[0], String(x.a)]))}; }); return d; };
  const html = `${W.length ? "" : `<div class="empty card">لا توجد مشتريات بانتظار المراجعة</div>`}${W.map(p => { const d = of(p), sh = flShort(p), one = (p.bills || []).length === 1;
      return `<div class="card fl-c ${p.recv ? "fl-hot" : ""}">${flHead(p, `${p.direct ? "شراء مباشر · " : `طلبه ${esc((p.asked || {}).name || "")} · اعتمده ${esc((p.okd || {}).name || "")} · `}اشتراه ${esc((p.bought || {}).name || "")} ${flTime((p.bought || {}).at)}`)}
      ${!p.recv ? `<div class="note warn">بانتظار ${flConfirms(p) === "approver" ? "مسؤول التشغيل" : "مدير الفرع"} ليؤكد وصول البضاعة. يُعتمد التسجيل بعد التأكيد.</div>` : sh.length ? `<div class="note bad"><b>وصل أقل مما اشتُري:</b> ${sh.map(l => `${esc(l.name)} (المشترى <span class="num">${flQ(flBought(p, l.id))}</span>، وصل <span class="num">${flQ((p.recv.q || {})[l.id])}</span>)`).join("، ")}${p.recv.note ? " · " + esc(p.recv.note) : ""}</div>` : `<div class="note ok">${esc(p.recv.name || "")} أكد وصول البضاعة كاملة${p.recv.note ? " · " + esc(p.recv.note) : ""}</div>`}
      <div class="tw"><table class="fl-tb"><thead><tr><th>الصنف</th>${p.direct ? "" : `<th class="n">المطلوب</th><th class="n">المعتمد</th>`}<th class="n">المشترى</th><th class="n">وصل</th>${one ? "" : `<th class="n">الفاتورة</th>`}<th class="n">المبلغ</th></tr></thead><tbody>
      ${(p.lines || []).map(l => { const q = flBought(p, l.id), i = (p.bills || []).findIndex(b => b.lines.some(z => z.l === l.id)), a = sumBy(p.bills || [], b => sumBy(b.lines.filter(z => z.l === l.id), z => n(z.a))), rq = p.recv ? n((p.recv.q || {})[l.id]) : null, no = (p.none || []).includes(l.id);
        const c = (v, was) => `<td class="n num ${Math.abs(n(v) - n(was)) > 1e-6 ? "fl-ch" : ""}">${flQ(v)}</td>`;
        return `<tr><td><b>${esc(l.name)}</b> <small class="muted">${esc(l.unit)}</small></td>${p.direct ? "" : `<td class="n num">${n(l.ask) ? flQ(l.ask) : "—"}</td>${c(l.ok, l.ask)}`}${no ? `<td class="n fl-ch">لم يتوفر</td><td class="n">—</td>` : !n(l.ok) ? `<td class="n">—</td><td class="n">—</td>` : c(q, l.ok) + (rq == null ? `<td class="n">—</td>` : c(rq, q))}${one ? "" : `<td class="n num">${i < 0 ? "—" : i + 1}</td>`}<td class="n num">${a ? fmt(a) : "—"}${a && q > 1 ? `<br><small class="muted" dir="ltr">${flQ(q)} × ${flQ(a / q)}</small>` : ""}</td></tr>`; }).join("")}
      </tbody><tfoot><tr><td><b>المجموع</b></td>${p.direct ? "" : "<td></td><td></td>"}<td></td><td></td>${one ? "" : "<td></td>"}<td class="n"><b class="num fl-tot">${fmt(flSum(p))}</b></td></tr></tfoot></table></div>
      ${(p.bills || []).map((b, i) => { const cat = d.cat[b.id] != null ? d.cat[b.id] : flCat(b); return `<div class="fl-bill"><div class="fl-l"><b>${one ? "" : `<span class="num">${i + 1}</span> · `}${esc(b.supplier)}</b><b class="num fl-tot">${fmt(flBillSum(b))}</b></div><div class="att-row" data-pics="${p.id}:${b.id}">${n(b.att) ? `<span class="small muted">جارٍ تحميل الصورة…</span>` : `<span class="small fl-ch">بدون صورة</span>`}</div>
        ${p.recv && !flRead() ? `<div class="fl-g"><label>رقم الفاتورة<input data-no="${p.id}:${b.id}" maxlength="40" autocomplete="off" value="${esc(d.no[b.id] || "")}"></label><label>تاريخ الفاتورة<input data-dt="${p.id}:${b.id}" type="date" max="${today()}" value="${esc(d.date[b.id] || flDay(p))}"></label><label>التصنيف<select data-cat="${p.id}:${b.id}">${opts(S.settings.categories, cat, "اختر التصنيف")}</select></label></div>
        ${flPayHtml("A|" + p.id + "|" + b.id, d.pay[b.id], flBillSum(b), own)}
        <label class="fl-ck"><input type="checkbox" data-ck="${p.id}:${b.id}" ${d.ok[b.id] ? "checked" : ""}> المبلغ مطابق للفاتورة الورقية</label>` : ""}</div>`; }).join("")}
      ${p.recv && !flRead() ? `<div class="fl-two"><button class="btn fl-big" type="button" data-post="${p.id}" ${(p.bills || []).every(b => d.ok[b.id]) && !S.flPosting ? "" : "disabled"}>${d.dup ? "تسجيل رغم التشابه" : "اعتماد التسجيل"}</button><button class="btn ghost fl-big" type="button" data-aret="${p.id}">إرجاع للمشتري</button></div><p class="small muted" style="margin:0">لا يدخل المبلغ في الحسابات إلا بعد الاعتماد.</p>` : ""}</div>`; }).join("")}`;
  return [html, el => {
    const two = v => v.split(":"), get = id => flAll().find(x => x.id === id);
    el.querySelectorAll("[data-pics]").forEach(async box => { const [a, b] = two(box.dataset.pics), bill = ((get(a) || {}).bills || []).find(x => x.id === b); if (!bill || !n(bill.att)) return;
      const k = a + "/" + b, C = S.flPics = S.flPics || {}, L = C[k] || await loadAttachments("buyFlow/" + k); if (L.length) C[k] = L; if (!box.isConnected) return; box.innerHTML = attThumbs(L) || `<span class="small fl-ch">تعذّر تحميل الصورة</span>`; bindThumbs(box); });
    el.querySelectorAll("[data-no]").forEach(i => i.oninput = () => { const [a, b] = two(i.dataset.no); A[a].no[b] = i.value; });
    el.querySelectorAll("[data-dt]").forEach(i => i.onchange = () => { const [a, b] = two(i.dataset.dt); A[a].date[b] = i.value; });
    el.querySelectorAll("[data-cat]").forEach(i => i.onchange = () => { const [a, b] = two(i.dataset.cat); A[a].cat[b] = i.value; });
    flPayBind(el, k => { const [, a, b] = k.split("|"), x = ((get(a) || {}).bills || []).find(z => z.id === b); return x ? flBillSum(x) : 0; });
    el.querySelectorAll("[data-ck]").forEach(i => i.onchange = () => { const [a, b] = two(i.dataset.ck), p = get(a); A[a].ok[b] = i.checked; const btn = el.querySelector(`[data-post="${a}"]`); if (btn && p) btn.disabled = !p.bills.every(x => A[a].ok[x.id]); });
    el.querySelectorAll("[data-aret]").forEach(b => b.onclick = () => { const p = get(b.dataset.aret); if (p) flReturn(p, "buy", "أرجع التسجيل للمشتري", "أُرجع للمشتري", {recv:{...p.recv, b:Object.fromEntries(flOkLines(p).map(l => [l.id, flQty(flBought(p, l.id))]))}}); });
    el.querySelectorAll("[data-post]").forEach(b => b.onclick = () => { const p = get(b.dataset.post); if (p) flPost(p, b); });
  }];
}
async function flPost(p, btn){
  const d = S.flA[p.id], buyer = buyerCanon((p.bought || {}).emp || (p.bought || {}).name || "");
  if (flBusy || S.flPosting) return;
  if (!p.recv || p.stage !== "acct") return;
  const J = p.bills.map(b => ({b, iid:flInvId(p, b), cat:d.cat[b.id] != null ? d.cat[b.id] : flCat(b), date:d.date[b.id] || flDay(p), no:(d.no[b.id] || "").trim()}));
  const bad = J.find(x => !x.cat); if (bad){ toast(`اختر تصنيف فاتورة «${bad.b.supplier}»`); return; }
  if (J.some(x => !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || x.date > today())){ toast("تاريخ الفاتورة غير صحيح"); return; }
  for (const x of J){ x.pay = flPayRead(d.pay[x.b.id], flBillSum(x.b), true); if (!x.pay) return; }
  /* cash on or before a day whose drawer was counted: did the money leave before the count or after it? (as on the invoices page) */
  for (const x of J){ const cash = x.pay.pay === "كاش" || (x.pay.pays || []).some(z => z.m === "كاش"); x.cashDate = null; if (!cash) continue;
    const K = [...S.recon.entries()].filter(([q, r]) => has(r.actualCash) && q >= x.date).map(([q]) => q).sort().pop(); if (!K) continue;
    const key = K + "|" + x.date, ans = d.cd[x.b.id]; if (!ans || ans.key !== key){ flCashAsk(p, x, K, key, btn); return; } if (ans.after) x.cashDate = addDays(K, 1); }
  /* the same paper entered before on the invoices page (or twice here): ask once */
  const dup = J.find(x => (S.invoices || []).some(v => v.id !== x.iid && supKey(v.supplier || "") === supKey(x.b.supplier) && (x.no ? String(v.no || "").trim() === x.no : v.date === x.date && Math.abs(invTotal(v) - flBillSum(x.b)) < 0.005)));
  if (dup && !d.dup){ d.dup = 1; flDraw(true); toast(`توجد فاتورة مشابهة لـ«${dup.b.supplier}» مسجلة من قبل. تأكد أنها ليست مكررة.`); return; }
  S.flPosting = true; btn.disabled = true; btn.textContent = "جارٍ التسجيل…";
  let ok = true;
  try {
    for (const x of J){
      const prod = (S.settings.productionCategories || []).includes(x.cat), k = pgOfCat(x.cat), tot = flBillSum(x.b);
      const L = x.b.lines.map(l => ({...(p.lines.find(z => z.id === l.l) || {}), q:n(l.q), a:r2(n(l.a))}));
      const data = {date:x.date, no:x.no, supplier:x.b.supplier, category:x.cat, beforeTax:tot, vat:null, ...(cus => ({pay:cus ? "مقسّمة" : x.pay.pay, pays:cus ? [{m:"من العهدة", a:tot, who:x.pay.who}] : x.pay.pays ? x.pay.pays.map(z => z.m === "من العهدة" ? {...z, who:x.pay.who} : z) : null}))(x.pay.pay === "من العهدة" && buyerKey(x.pay.who) !== buyerKey(buyer)), status:"مدفوعة", production:prod, pgroup:prod ? k : null, buyer, cashDate:x.cashDate, qty:null, unit:null, po:null, split:null, flow:p.id,
        items:(it => it.length ? it : null)(L.filter(l => l.ing).map(l => ({ing:l.ing, q:Math.round(l.q * (n(l.f) || 1) * 1000) / 1000, a:l.a}))),
        lines:prod ? L.map(l => ({d:l.name, q:l.q, u:l.unit || "وحدة", k, a:l.a, ...(l.ing ? {ing:l.ing} : {})})) : null,
        notes:`${p.direct ? "شراء مباشر" : "طلب شراء"} رقم ${p.no}${prod ? "" : " · " + L.map(l => `${l.name} ${flQ(l.q)} ${l.unit || ""}`.trim()).join("، ")}`, att:n(x.b.att)};
      if (!(ok = await recWrite("invoices", x.iid, data, null, ""))) break;
      if (!(ok = await syncInvCus(x.iid, data))) break;
      /* the pictures move to the invoice, so they open from the invoices page too */
      if (n(x.b.att)) for (const a of await loadAttachments(`buyFlow/${p.id}/${x.b.id}`)) if (!(ok = await write(() => S.db.doc("attachments/" + a.id).update({parent:"invoices/" + x.iid}), ""))) break;
      if (!ok) break;
    }
    if (ok) ok = await flPatch(p, {stage:"done", back:null, posted:flSign({total:flSum(p)}), bills:p.bills.map(b => { const x = J.find(z => z.b.id === b.id); return {...b, ...x.pay, no:x.no, category:x.cat, date:x.date, invId:x.iid}; })}, "اعتمد التسجيل", "سُجّلت المشتريات في الحسابات");
    if (ok) delete S.flA[p.id];
    else toast("لم يكتمل التسجيل. اضغط «اعتماد التسجيل» مرة أخرى ليُستكمل، ولن يتكرر ما سُجّل.");
  } finally { S.flPosting = false; flDraw(true); }
}

function flCashAsk(p, x, K, key, btn){
  $("#sheet").innerHTML = `<div class="entry fl"><h3 style="margin:0">متى خرج الكاش من الخزنة؟</h3><p style="margin:0">فاتورة <b>${esc(x.b.supplier)}</b> بتاريخ <span class="num">${dmy(x.date)}</span>، والخزنة جُردت يوم <span class="num">${dmy(K)}</span>.</p>
    <button class="btn fl-2" type="button" id="fq_b">قبل الجرد (الجرد شامل لها)</button><button class="btn fl-2" type="button" id="fq_a">بعد الجرد (دُفع لاحقاً أو عُوّض المشتري بعده)</button><button class="btn ghost fl-2" type="button" id="fq_x">إغلاق</button></div>`;
  $("#modal").classList.add("open"); $("#fq_x").onclick = closeModal;
  const go = after => { S.flA[p.id].cd[x.b.id] = {key, after}; closeModal(); const cur = flAll().find(z => z.id === p.id), b = document.querySelector(`[data-post="${p.id}"]`); if (cur && b) flPost(cur, b); };
  $("#fq_b").onclick = () => go(false); $("#fq_a").onclick = () => go(true);
}

/* ================= المتابعة ================= */
function flWatch(){
  const [a, b] = curR(), open = flAll().filter(p => !["done", "cancelled"].includes(p.stage)).sort((x, y) => flAt(x) < flAt(y) ? -1 : 1), old = flAll().filter(p => ["done", "cancelled"].includes(p.stage) && (p.date || "") >= a && (p.date || "") <= b).sort((x, y) => n(y.no) - n(x.no));
  const since = p => { const t = ((p.log || []).slice(-1)[0] || {}).at || flAt(p), h = Math.floor((Date.now() - new Date(t)) / 36e5); return h < 1 ? "منذ أقل من ساعة" : h < 24 ? `منذ <span class="num">${h}</span> ساعة` : `منذ <span class="num">${Math.floor(h / 24)}</span> يوم`; };
  const bar = p => { const k = p.stage === "done" ? 5 : p.stage === "acct" ? (p.recv ? 4 : 3) : p.stage === "buy" ? 2 : p.stage === "review" ? 1 : 0; return `<div class="fl-bar ${p.stage}" aria-hidden="true">${[1,2,3,4,5].map(i => `<i class="${i <= k ? "on" : ""}"></i>`).join("")}</div>`; };
  const row = p => `<button type="button" class="card fl-c fl-m fl-w" data-see="${p.id}"><div class="fl-l"><b>${p.direct ? "شراء مباشر" : "طلب"} <span class="num">${esc(String(p.no))}</span></b><b class="num">${flSum(p) ? fmt(flSum(p)) : "—"}</b></div>${bar(p)}<div class="fl-l small"><b>${p.stage === "acct" && !p.recv ? "بانتظار تأكيد الوصول" : p.direct && p.stage === "buy" ? "رجع للمشتري للتصحيح" : FL_WHERE[p.stage]}${p.direct && p.bills[0] ? " · " + esc(p.bills[0].supplier) : ""}</b><span class="muted">${["done", "cancelled"].includes(p.stage) ? `<span class="num">${dmy(p.date)}</span>` : since(p)}</span></div></button>`;
  const html = `<h3 class="fl-s">طلبات جارية</h3>${open.map(row).join("") || `<div class="empty card">لا توجد طلبات جارية</div>`}<h3 class="fl-s">المنتهية · ${esc(rgShort())}${old.length ? ` · <span class="num">${fmt(sumBy(old.filter(p => p.stage === "done"), flSum))}</span> ريال` : ""}</h3>${old.map(row).join("") || `<div class="empty card">لا توجد طلبات منتهية في هذه الفترة</div>`}`;
  return [html, el => el.querySelectorAll("[data-see]").forEach(x => x.onclick = () => flSee(x.dataset.see))];
}
function flSee(id){
  const p = flAll().find(x => x.id === id); if (!p) return;
  $("#sheet").innerHTML = `<div class="entry fl"><div class="fl-l"><h3 style="margin:0">طلب رقم <span class="num">${esc(String(p.no))}</span></h3>${flChip(p)}</div>${flBack(p)}
    ${(p.lines || []).map(l => { const q = flBought(p, l.id); return `<div class="fl-l fl-li"><b>${esc(l.name)}</b><span class="small">طُلب <span class="num">${flQ(l.ask)}</span>${p.okd ? ` · اعتُمد <span class="num">${flQ(l.ok)}</span>` : ""}${(p.none || []).includes(l.id) ? " · لم يتوفر" : q ? ` · اشتُري <span class="num">${flQ(q)}</span>` : ""}${p.recv && q ? ` · وصل <span class="num">${flQ((p.recv.q || {})[l.id])}</span>` : ""}</span></div>`; }).join("")}
    ${(p.bills || []).map(b => `<div class="fl-l"><span>${esc(b.supplier)}${b.no ? ` · <span class="num">${esc(b.no)}</span>` : ""}${b.pay ? ` · <span class="small">${flPayText(b)}</span>` : ""}</span><b class="num">${fmt(flBillSum(b))}</b></div><div class="att-row" data-sp="${b.invId ? "invoices/" + b.invId : `buyFlow/${p.id}/${b.id}`}"></div>`).join("")}
    <h4 style="margin:8px 0 0">ما حدث</h4>${(p.log || []).map(x => `<div class="small"><b>${esc(x.name || "")}</b>: ${esc(x.act)} · <span class="muted">${flTime(x.at)}</span></div>`).join("")}
    <button class="btn ghost fl-2" type="button" id="fs_x">إغلاق</button>${S.canEdit && !["done", "cancelled"].includes(p.stage) ? `<button class="btn danger fl-2" type="button" id="fs_c">إلغاء الطلب</button>` : ""}</div>`;
  $("#modal").classList.add("open"); $("#fs_x").onclick = closeModal;
  document.querySelectorAll("[data-sp]").forEach(async x => { const L = await loadAttachments(x.dataset.sp); if (x.isConnected){ x.innerHTML = attThumbs(L); bindThumbs(x); } });
  if ($("#fs_c")) armDelete($("#fs_c"), async () => { if (await flPatch(p, {stage:"cancelled"}, "ألغى الطلب", "أُلغي الطلب")) closeModal(); }, "اضغط مرة أخرى لتأكيد الإلغاء");
}

VIEWS.flow = {v:viewFlow, bind:bindFlow, list:renderFlow};
/* the first purchasing page is replaced by this one; an old link or shortcut to it opens here */
VIEWS.buy = VIEWS.flow;
if (location.hash === "#buy") history.replaceState(null, "", "#flow");
addEventListener("hashchange", e => { if (location.hash === "#buy"){ e.stopImmediatePropagation(); location.replace("#flow"); } }, true);

/* the owner's full backup (الإعدادات ← النسخ الاحتياطي) covers the requests too */
function flBackup(){ const L = window.__accFb && window.__accFb.backup && window.__accFb.backup.ACC_COLLS; if (L && !L.includes("buyFlow")) L.push("buyFlow"); }
