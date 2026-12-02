// PIN pad for the POS lock screen and manager approvals.
// PinPad.ask({ title, sub, cancel: true, check: async pin => true | 'error text' }) resolves with the PIN, or null if cancelled.
(function () {
  const LX = (a, b) => (window.App && App.lang === 'en' ? b : a);
  const css = `
  .pp-bg{position:fixed;inset:0;z-index:200;background:rgba(28,26,23,.72);display:grid;place-items:center;backdrop-filter:blur(3px)}
  .pp-bg.full{background:#1F1B16}
  .pp{background:#FBF7F2;border-radius:22px;padding:22px;width:min(92vw,330px);text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.4)}
  .pp h2{margin:0 0 4px;font-size:1.25rem}.pp .sub{color:#6F6A62;font-size:.9rem;min-height:1.2em}
  .pp .dots{display:flex;gap:12px;justify-content:center;margin:18px 0 8px}
  .pp .dots i{width:14px;height:14px;border-radius:50%;border:2px solid #1C1A17;display:block}
  .pp .dots i.on{background:#1C1A17}
  .pp .err{color:#C2362B;font-weight:700;font-size:.9rem;min-height:1.3em}
  .pp .keys{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px;direction:ltr}
  .pp .keys button{height:62px;border-radius:16px;border:1px solid #E6DED2;background:#fff;font:inherit;font-size:1.5rem;font-weight:700;cursor:pointer;color:#1C1A17}
  .pp .keys button:active{background:#F1EADF}
  .pp .keys .ok{background:#E2552B;border-color:#E2552B;color:#fff;font-size:1.1rem}
  .pp .keys .fn{font-size:1.1rem;color:#6F6A62}
  .pp .cancel{margin-top:12px;background:none;border:0;color:#6F6A62;font:inherit;cursor:pointer;text-decoration:underline}
  .pp.shake{animation:ppshake .35s}@keyframes ppshake{25%{transform:translateX(-8px)}75%{transform:translateX(8px)}}`;
  function ensureCss() { if (document.getElementById('pp-css')) return; const s = document.createElement('style'); s.id = 'pp-css'; s.textContent = css; document.head.appendChild(s); }

  function ask(opt) {
    ensureCss();
    opt = opt || {};
    return new Promise(resolve => {
      let pin = '', busy = false;
      const max = 6, min = 4;
      const bg = document.createElement('div'); bg.className = 'pp-bg' + (opt.full ? ' full' : '');
      bg.innerHTML = `<div class="pp" role="dialog" aria-modal="true"><h2>${opt.title || ''}</h2><div class="sub">${opt.sub || ''}</div>
        <div class="dots">${'<i></i>'.repeat(min)}</div><div class="err"></div>
        <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-k="${n}">${n}</button>`).join('')}
          <button type="button" class="fn" data-k="del">⌫</button><button type="button" data-k="0">0</button><button type="button" class="ok" data-k="ok">✓</button></div>
        ${opt.cancel === false ? '' : `<button type="button" class="cancel" data-k="cancel">${LX('إلغاء', 'Cancel')}</button>`}</div>`;
      document.body.appendChild(bg);
      const box = bg.querySelector('.pp'), dots = bg.querySelector('.dots'), err = bg.querySelector('.err');
      const draw = () => { const n = Math.max(min, pin.length); dots.innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < pin.length ? 'on' : ''}"></i>`).join(''); };
      const done = v => { document.removeEventListener('keydown', onKey, true); bg.remove(); resolve(v); };
      const fail = msg => { err.textContent = msg; pin = ''; draw(); box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); };
      async function submit() {
        if (busy) return;
        if (pin.length < min) { fail(LX('الرمز من 4 إلى 6 أرقام', 'PIN is 4–6 digits')); return; }
        if (!opt.check) { done(pin); return; }
        busy = true; err.textContent = '…';
        let r; try { r = await opt.check(pin); } catch (e) { r = (window.App && App.errMsg) ? App.errMsg(e) : String(e); }
        busy = false;
        if (r === true) done(pin); else fail(typeof r === 'string' ? r : LX('الرمز غلط', 'Wrong PIN'));
      }
      function press(k) {
        if (k === 'cancel') return done(null);
        if (k === 'del') { pin = pin.slice(0, -1); err.textContent = ''; return draw(); }
        if (k === 'ok') return submit();
        if (pin.length < max) { pin += k; err.textContent = ''; draw(); if (pin.length === max) submit(); }
      }
      bg.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); });
      function onKey(e) {
        if (/^\d$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); press(e.key); }
        else if (e.key === 'Backspace') { e.preventDefault(); press('del'); }
        else if (e.key === 'Enter') { e.preventDefault(); press('ok'); }
        else if (e.key === 'Escape' && opt.cancel !== false) { e.preventDefault(); press('cancel'); }
      }
      document.addEventListener('keydown', onKey, true);
      draw();
    });
  }

  // manager approval for one action: returns an approval token or null
  async function approve(restaurantId, what) {
    let token = null;
    const pin = await ask({
      title: '🔐 ' + LX('موافقة المدير', 'Manager approval'), sub: what || LX('هالعملية بدها رمز المدير', 'This action needs a manager PIN'),
      check: async p => {
        const { data, error } = await sb.rpc('pos_manager_approve', { p_restaurant: restaurantId, p_pin: p });
        if (error) return App.errMsg(error);
        if (!data || !data.ok) return LX('مش رمز مدير', 'Not a manager PIN');
        token = data.approval; return true;
      }
    });
    return pin ? token : null;
  }
  window.PinPad = { ask, approve };
})();
