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
  new MutationObserver(dress).observe(document.documentElement, {childList:true, subtree:true}); dress();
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
