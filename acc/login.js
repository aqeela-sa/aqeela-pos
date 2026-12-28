/* ---------- الدخول باسم مستخدم ----------
   A team member signs in with a simple name («جنيد») instead of an e-mail. Firebase itself knows accounts by e-mail only, so the
   name stands for an inner address on the program's own ending, which nobody sees or needs. An address typed whole works as before.
   A forgotten password: the owner sets a new one from الإعدادات ← الفريق; that makes the next version of the inner address
   (m-name.2, .3 …) and moves the member's entry to it, so the old password opens nothing. */
window.accUser = (() => {
  const END = "@aqeela-pos.app", MAX = 4;
  const norm = v => String(v || "").replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[\u064B-\u0652\u0640\s]/g, "").replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();
  const base = v => { const s = norm(v); if (!s) return ""; return "m-" + (/^[a-z0-9_-]+$/.test(s) ? s : "u" + [...new TextEncoder().encode(s)].map(b => b.toString(16).padStart(2, "0")).join("")); };
  const mail = (v, k) => base(v) + (k > 1 ? "." + k : "") + END;
  const isUser = m => /^m-[a-z0-9_-]+(\.\d)?@aqeela-pos\.app$/.test(String(m || "").toLowerCase());
  const verOf = m => { const x = String(m || "").match(/\.(\d)@aqeela-pos\.app$/); return x ? +x[1] : 1; };
  const ok = v => { const s = norm(v); return s.length >= 3 && base(v).length <= 58 && !/[@.,/\\]/.test(s); };
  return {norm, mail, isUser, verOf, ok, MAX, END};
})();
(() => {
  const U = window.accUser, WHO = "acc-login-name";
  let pass = false, key = null;
  const apiKey = async () => key || (key = (await import("../firebase-config.js")).firebaseConfig.apiKey);
  const tryIn = async (email, password) => { const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + encodeURIComponent(await apiKey()), {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({email, password, returnSecureToken:false})}); return r.ok; };
  const dress = () => { const i = document.getElementById("acc_em"); if (!i || i.dataset.u) return; i.dataset.u = "1";
    i.type = "text"; i.inputMode = "text"; i.dir = "auto"; i.autocapitalize = "none"; i.spellcheck = false;
    const l = document.querySelector('label[for="acc_em"]'); if (l) l.textContent = "اسم المستخدم أو البريد";
    let last = ""; try { last = sessionStorage.getItem(WHO) || localStorage.getItem(WHO) || ""; } catch(e){}
    if (U.isUser(i.value) || !i.value) i.value = last; };
  /* the eye in the password box: shows what was typed, hides it again; hidden each time the screen opens and before it is sent */
  const EYE = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
  const eye = () => { const p = document.getElementById("acc_pw"); if (!p || p.dataset.eye) return; p.dataset.eye = "1";
    const w = document.createElement("div"), b = document.createElement("button"); w.style.cssText = "position:relative;display:block;width:100%"; p.parentNode.insertBefore(w, p); w.appendChild(p); w.appendChild(b);
    p.style.width = "100%"; p.style.boxSizing = "border-box"; p.style.paddingRight = "52px";
    b.type = "button"; b.id = "acc_eye"; b.style.cssText = "position:absolute;right:2px;top:0;bottom:0;margin:auto 0;width:46px;height:44px;min-width:0;padding:0;border:0;background:none;box-shadow:none;color:#5F6166;cursor:pointer;display:grid;place-items:center";
    const set = on => { p.type = on ? "text" : "password"; b.setAttribute("aria-pressed", on); b.title = on ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"; b.setAttribute("aria-label", b.title);
      b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EYE}${on ? '<path d="M4 4l16 16"/>' : ""}</svg>`; };
    set(false); b.onclick = () => { set(p.type === "password"); p.focus(); };
    p.form && p.form.addEventListener("submit", () => set(false), true); };
  new MutationObserver(() => { dress(); eye(); }).observe(document.documentElement, {childList:true, subtree:true}); dress(); eye();
  document.addEventListener("submit", async e => { const f = e.target; if (!f || f.id !== "acc_lg_f") return;
    if (pass){ pass = false; return; }
    const i = document.getElementById("acc_em"), p = document.getElementById("acc_pw"), v = i.value.trim(); if (!v || v.includes("@")) return;
    e.preventDefault(); e.stopImmediatePropagation();
    try { sessionStorage.setItem(WHO, v); } catch(x){}   /* kept in the box if the password was wrong */
    const b = document.getElementById("acc_go"), t = b.textContent; b.disabled = true; b.textContent = "جارٍ الدخول…";
    let k = 1; try { const R = await Promise.all(Array.from({length:U.MAX}, (_, j) => tryIn(U.mail(v, j + 1), p.value))); const hit = R.lastIndexOf(true); if (hit >= 0){ k = hit + 1; try { localStorage.setItem(WHO, v); } catch(x){} } } catch(x){}
    b.disabled = false; b.textContent = t;
    /* the program's own sign-in goes on with the inner address; what the person sees stays the name */
    i.style.color = "transparent"; i.value = U.mail(v, k); pass = true; f.requestSubmit();
    setTimeout(() => { const j = document.getElementById("acc_em"); if (j && U.isUser(j.value)) j.value = v; if (j) j.style.color = ""; }, 60);
  }, true);
})();
