// Shared header, footer, sign-in and WhatsApp links for the public website pages.
(function () {
  const WA = '96877455995', IG = 'drivemenu.app';
  // Restaurants shown in "Restaurants working with us": add one only with that restaurant's OK. logo: an image path, or leave it out for the name.
  const CLIENTS = [{ name: 'Camel Cookies' }];
  const ICON = {
    car: '<path d="M4 16V12.5L6 8a2 2 0 0 1 1.8-1.2h8.4A2 2 0 0 1 18 8l2 4.5V16z"/><path d="M6 16v2M18 16v2"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    check: '<path d="M5 12.5l4.2 4.2L19 7"/>', minus: '<path d="M7 12h10"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
    wa: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8A4 4 0 0 1 10.7 11l.8-1-1-2z"/>',
    ig: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8" fill="currentColor"/>',
    pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    table: '<path d="M3 9h18M5 9v11M19 9v11M8 9V5h8v4"/>', bag: '<path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', pos: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    chef: '<path d="M7 14a4 4 0 1 1 1.5-7.7A4 4 0 0 1 16 5a4 4 0 0 1 1 7.9V20H7z"/><path d="M7 17h10"/>', box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    gift: '<rect x="3" y="9" width="18" height="12" rx="1"/><path d="M3 13h18M12 9v12M12 9c-2-4-6-4-6-1.5S9 9 12 9zM12 9c2-4 6-4 6-1.5S15 9 12 9z"/>',
    scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10"/>',
    tap: '<path d="M9 11V5a2 2 0 0 1 4 0v6M13 10a2 2 0 0 1 4 0v2M17 11a2 2 0 0 1 4 0v4a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L5 15a2 2 0 0 1 3-2.5L9 14"/>',
    bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0"/>',
    coins: '<circle cx="9" cy="9" r="6"/><path d="M15.5 9.5A6 6 0 1 1 9.5 15.5"/>', layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>', device: '<rect x="2" y="4" width="14" height="10" rx="2"/><rect x="17" y="8" width="5" height="12" rx="1"/><path d="M6 18h6"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>', shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>'
  };
  const svg = (k, sw = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k] || ''}</svg>`;
  window.SiteIcon = svg;
  const path = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';
  const pages = [['/', 'nav_home'], ['/services', 'nav_services'], ['/pricing', 'nav_pricing'], ['/about', 'nav_about'], ['/contact', 'nav_contact']];
  const links = pages.map(([h, k]) => `<a href="${h}" class="${(h === '/' ? path === '/' || path === '/index' : path === h) ? 'on' : ''}" data-i18n="${k}"></a>`).join('');

  document.body.classList.add('site');
  document.body.insertAdjacentHTML('afterbegin', `
    <header class="s-head"><div class="wrap">
      <a class="s-logo" href="/"><i>${svg('car')}</i><span data-i18n="brand"></span></a>
      <nav class="s-nav" aria-label="Main">${links}</nav>
      <div class="grow"></div>
      <button class="langsw" data-lang-toggle aria-label="Language"></button>
      <button class="btn hide-m" id="sLogin" data-i18n="login"></button>
      <button type="button" class="btn primary hide-m" id="sStart" data-i18n="cta_start"></button>
      <button class="s-burger" id="sBurger" aria-label="Menu" aria-expanded="false">${svg('menu')}</button>
    </div>
    <nav class="s-mnav" id="sMnav">${links}<a href="#" id="sStartM" data-i18n="cta_start" style="color:var(--s-brand)"></a><a href="#" id="sLoginM" data-i18n="login"></a><a data-wa="ask" target="_blank" rel="noopener" data-i18n="cta_demo"></a></nav></header>`);
  document.body.insertAdjacentHTML('beforeend', `
    <footer class="s-foot"><div class="wrap">
      <div class="cols">
        <div><a class="s-logo" href="/"><i>${svg('car')}</i><span data-i18n="brand"></span></a><p data-i18n="f_about"></p><p style="color:var(--s-ink);font-weight:700" data-i18n="f_by"></p></div>
        <div><h4 data-i18n="f_pages"></h4>${pages.map(([h, k]) => `<a href="${h}" data-i18n="${k}"></a>`).join('')}</div>
        <div><h4 data-i18n="f_reach"></h4><a data-wa="ask" target="_blank" rel="noopener"><span data-i18n="ct_wa"></span> · <span class="ltr">+968 7745 5995</span></a><a href="https://instagram.com/${IG}" target="_blank" rel="noopener"><span data-i18n="ct_ig"></span> · <span class="ltr">@${IG}</span></a><a href="/contact" data-i18n="f_place"></a></div>
      </div>
      <div class="bottom"><span>© <span id="sYear"></span> DriveMenu · <span data-i18n="f_rights"></span></span><span><a href="/privacy" data-i18n="privacy"></a><a href="/terms" data-i18n="terms"></a></span></div>
    </div></footer>
    <div class="modal-bg hidden" id="authModal"><div class="modal" style="max-width:420px">
      <div class="row spread"><h2 id="authTitle" style="margin:0"></h2><button class="btn ghost sm" id="authClose" aria-label="Close">✕</button></div>
      <form id="authForm" class="stack" style="margin-top:16px">
        <label class="field"><span data-i18n="email"></span><input type="email" id="authEmail" required autocomplete="email" dir="ltr"></label>
        <label class="field"><span data-i18n="password"></span><input type="password" id="authPass" required minlength="6" autocomplete="current-password" dir="ltr"></label>
        <button class="btn primary block lg" id="authSubmit" type="submit"></button>
        <p class="small muted" style="text-align:center"><span id="authSwitchText"></span> <a href="#" id="authSwitch"></a></p>
      </form></div></div>`);
  document.getElementById('sYear').textContent = new Date().getFullYear();

  // clients strip (any element with data-clients)
  document.querySelectorAll('[data-clients]').forEach(el => {
    if (!CLIENTS.length) { el.closest('section').style.display = 'none'; return; }
    el.innerHTML = CLIENTS.map(c => `<div class="lg">${c.logo ? `<img src="${c.logo}" alt="${App.esc(c.name)}">` : App.esc(c.name)}</div>`).join('');
  });
  // icons placed with data-icon
  document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = svg(el.dataset.icon); });

  // WhatsApp links
  const waMsg = k => 'https://wa.me/' + WA + '?text=' + encodeURIComponent(k === 'ask' ? (App.lang === 'ar' ? 'مرحبا، بدي أعرف أكثر عن نظام درايف منيو لمطعمي' : 'Hi, I would like to know more about DriveMenu for my restaurant') : (App.lang === 'ar' ? 'مرحبا، مهتم بـ ' : 'Hi, I am interested in the ') + App.t(k));
  const setWa = () => document.querySelectorAll('[data-wa]').forEach(a => a.href = waMsg(a.dataset.wa));
  setWa(); document.addEventListener('langchange', setWa);
  window.SiteWA = (text) => 'https://wa.me/' + WA + '?text=' + encodeURIComponent(text);

  // mobile menu
  const bg = document.getElementById('sBurger'), mn = document.getElementById('sMnav');
  bg.onclick = () => { const o = mn.classList.toggle('open'); bg.setAttribute('aria-expanded', o); };

  // sign in / sign up
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search), next = params.get('next') || '/dashboard';
  let mode = 'login';
  const renderAuth = () => { $('authTitle').textContent = App.t(mode); $('authSubmit').textContent = App.t(mode); $('authSwitchText').textContent = App.t(mode === 'login' ? 'no_account' : 'have_account'); $('authSwitch').textContent = App.t(mode === 'login' ? 'signup' : 'login'); $('authPass').autocomplete = mode === 'login' ? 'current-password' : 'new-password'; };
  window.openAuth = m => { mode = m; renderAuth(); $('authModal').classList.remove('hidden'); $('authEmail').focus(); };
  $('authClose').onclick = () => $('authModal').classList.add('hidden');
  $('authSwitch').onclick = e => { e.preventDefault(); mode = mode === 'login' ? 'signup' : 'login'; renderAuth(); };
  document.addEventListener('langchange', renderAuth);
  const showNote = html => { let n = $('authNote'); if (!n) { n = document.createElement('div'); n.id = 'authNote'; n.style.cssText = 'margin:12px 0;padding:14px 16px;border-radius:14px;background:#FBE4D9;color:#2A1F17;font-size:15px;line-height:1.7'; $('authForm').prepend(n); } n.innerHTML = html; n.hidden = !html; };
  $('authForm').onsubmit = async e => {
    e.preventDefault();
    const email = $('authEmail').value.trim(), password = $('authPass').value; $('authSubmit').disabled = true;
    try {
      if (mode === 'signup') {
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + '/dashboard' } });
        if (error) throw error;
        if (data.session) { location.href = next; return; }
        mode = 'login'; renderAuth(); showNote(App.lang === 'ar'
          ? `✉️ أرسلنا رابط تأكيد على <b dir="ltr">${App.esc ? App.esc(email) : email}</b>. افتح الإيميل (وافحص الـ Spam) واضغط الرابط، بعدين سجّل دخول هون.`
          : `✉️ We sent a confirmation link to <b dir="ltr">${App.esc ? App.esc(email) : email}</b>. Open it (check spam too), tap the link, then log in here.`);
      } else { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; location.href = next; }
    } catch (err) { App.toast(App.errMsg(err), 'bad'); } finally { $('authSubmit').disabled = false; }
  };
  const loginBtns = [$('sLogin'), $('sLoginM')];
  loginBtns.forEach(b => b.onclick = e => { e.preventDefault(); openAuth('login'); });
  let signedIn = false;
  const startBtns = [$('sStart'), $('sStartM'), ...document.querySelectorAll('[data-signup]')];
  startBtns.forEach(b => b.onclick = e => { e.preventDefault(); if (signedIn) location.href = '/dashboard'; else { mn.classList.remove('open'); openAuth('signup'); } });
  (async () => {
    try {
      const { data } = await sb.auth.getSession();
      if (data.session) signedIn = true;
      if (data.session) loginBtns.forEach(b => { b.setAttribute('data-i18n', 'dashboard'); b.textContent = App.t('dashboard'); b.onclick = e => { e.preventDefault(); location.href = '/dashboard'; }; });
      else if (params.get('login')) openAuth('login');
    } catch (e) {}
  })();
  App.applyLang();
})();
