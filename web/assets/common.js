// Shared helpers
(function () {
  const cfg = window.APP_CONFIG || {};
  window.sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);

  let lang = 'ar';
  try { lang = localStorage.getItem('lang') || 'ar'; } catch (e) {}
  const params = new URLSearchParams(location.search);
  if (params.get('lang') === 'en' || params.get('lang') === 'ar') lang = params.get('lang');

  window.App = {
    get lang() { return lang; },
    t(key) { return (I18N[lang] && I18N[lang][key]) || I18N.ar[key] || key; },
    setLang(l) {
      lang = l;
      try { localStorage.setItem('lang', l); } catch (e) {}
      App.applyLang();
      document.dispatchEvent(new CustomEvent('langchange'));
    },
    toggleLang() { App.setLang(lang === 'ar' ? 'en' : 'ar'); },
    applyLang() {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
      document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = App.t(el.dataset.i18n); });
      document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = App.t(el.dataset.i18nPh); });
      document.querySelectorAll('[data-lang-toggle]').forEach(el => { el.setAttribute('dir', 'ltr'); el.innerHTML = `<span class="${lang === 'ar' ? 'on' : ''}" data-l="ar">AR</span><span class="${lang === 'en' ? 'on' : ''}" data-l="en">EN</span>`; });
    },
    // pick localized field: obj.name_ar / obj.name_en
    L(obj, field) {
      if (!obj) return '';
      return obj[field + '_' + lang] || obj[field + '_' + (lang === 'ar' ? 'en' : 'ar')] || '';
    },
    money(v, currency) {
      const cur = currency || 'OMR';
      const digits = ['OMR', 'KWD', 'BHD', 'JOD'].includes(cur) ? 3 : 2;
      try {
        return new Intl.NumberFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-OM', {
          style: 'currency', currency: cur, minimumFractionDigits: digits, maximumFractionDigits: digits
        }).format(Number(v || 0));
      } catch (e) { return Number(v || 0).toFixed(digits) + ' ' + cur; }
    },
    esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    toast(msg, kind) {
      let box = document.getElementById('toasts');
      if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
      const el = document.createElement('div');
      el.className = 'toast ' + (kind || '');
      el.textContent = msg;
      box.appendChild(el);
      setTimeout(() => el.classList.add('out'), 3200);
      setTimeout(() => el.remove(), 3700);
    },
    errMsg(e) {
      const m = (e && (e.message || e.error_description)) || String(e);
      const map = {
        RESTAURANT_CLOSED: 'closed_msg', RESTAURANT_SUSPENDED: 'suspended_msg', NOT_ALLOWED: 'not_admin', CARD_DECLINED: 'card_declined', USER_NOT_FOUND: 'user_not_found',
        CAR_PLATE_REQUIRED: 'plate_required', PHONE_REQUIRED: 'phone_required', OPTION_REQUIRED: 'option_required', BAD_OPTIONS: 'option_required', restaurants_payment_any: 'need_one_method', EMPTY_CART: 'empty_cart', ORDER_NOT_FOUND: 'not_found'
      };
      if (m.includes('MANAGER_REQUIRED')) return lang === 'ar' ? 'هالعملية بدها موافقة المدير' : 'This needs a manager approval';
      if (m.includes('REQUEST_LIMIT')) return lang === 'ar' ? 'أرسلت طلبات كثير، جرّب بعد شوي' : 'Too many requests, try again later';
      if (m.includes('SERVICE_ALREADY_ACTIVE')) return lang === 'ar' ? 'الخدمة مفعّلة عندك' : 'This service is already active';
      if (m.includes('TOO_MANY_ATTEMPTS')) return lang === 'ar' ? 'محاولات كثيرة غلط، استنى 5 دقايق' : 'Too many wrong PINs, wait 5 minutes';
      if (m.includes('PIN_TAKEN')) return lang === 'ar' ? 'هالرمز مستخدم لموظف تاني' : 'This PIN is used by another staff member';
      if (m.includes('BAD_PIN_FORMAT')) return lang === 'ar' ? 'الرمز لازم يكون من 4 إلى 6 أرقام' : 'PIN must be 4–6 digits';
      if (m.includes('OUT_OF_STOCK')) return (lang === 'ar' ? 'خلصت الكمية: ' : 'Sold out: ') + (m.split('OUT_OF_STOCK:')[1] || '').split('\n')[0];
      if (m.includes('SERVICE_INACTIVE')) return lang === 'ar' ? 'هالخدمة مش مفعّلة لهالمحل' : 'This service is not active for this restaurant';
      if (m.includes('PIECES_COUNT')) return lang === 'ar' ? 'عدد القطع لازم يطابق حجم البوكس' : 'Pick exactly the number of pieces in the box';
      if (m.includes('PIECES_LIMIT')) return lang === 'ar' ? 'تجاوزت الحد المسموح لهالنكهة' : 'Too many of one flavour for this box';
      for (const k in map) if (m.includes(k)) return App.t(map[k]);
      if (m.includes('duplicate key') && m.includes('slug')) return lang === 'ar' ? 'هذا الرابط مستخدم، اختر رابط آخر' : 'This link is taken, choose another';
      return App.t('error') + ': ' + m;
    },
    optsGroup(opts) {
      const out = [], idx = {};
      (opts || []).forEach(o => { const k = (o.group_en || '') + '|' + (o.name_en || o.name_ar); if (idx[k] != null) out[idx[k]].n++; else { idx[k] = out.length; out.push({ o, n: 1 }); } });
      return out.map(x => (x.n > 1 ? x.n + '× ' : '') + App.L(x.o, 'name'));
    },
    optsText(opts) {
      if (!opts || !opts.length) return '';
      return ' (' + App.optsGroup(opts).map(s => App.esc(s)).join(lang === 'ar' ? '، ' : ', ') + ')';
    },
    async callFn(name, body, auth) {
      const cfg = window.APP_CONFIG || {};
      let bearer = cfg.SUPABASE_KEY;
      if (auth) { const { data } = await sb.auth.getSession(); if (data.session) bearer = data.session.access_token; }
      const r = await fetch(cfg.SUPABASE_URL + '/functions/v1/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.SUPABASE_KEY, Authorization: 'Bearer ' + bearer }, body: JSON.stringify(body) });
      let j = {}; try { j = await r.json(); } catch (e) {}
      if (!r.ok || j.error) return { error: { message: j.error || ('HTTP ' + r.status), detail: j.detail } };
      return { data: j };
    },
    baseUrl() { return location.origin; },
    menuUrl(slug) { return location.origin + '/r/' + slug; },
    async requireAuth() {
      const { data } = await sb.auth.getSession();
      if (!data.session) { location.href = '/?login=1&next=' + encodeURIComponent(location.pathname + location.search); return null; }
      return data.session;
    },
    minutesLeft(iso, serverOffsetMs) {
      if (!iso) return null;
      const now = Date.now() + (serverOffsetMs || 0);
      return Math.ceil((new Date(iso).getTime() - now) / 60000);
    },
    timeAgo(iso) {
      const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
      return m <= 0 ? (lang === 'ar' ? 'الآن' : 'now') : (m + ' ' + App.t('min_short'));
    }
  };

  document.addEventListener('DOMContentLoaded', () => {
    App.applyLang();
    document.querySelectorAll('[data-lang-toggle]').forEach(b => b.addEventListener('click', e => { const l = e.target.closest('[data-l]')?.dataset.l; if (l) { if (l !== App.lang) App.setLang(l); } else App.toggleLang(); }));
  });
})();
