// Customers (CRM): a list built from the restaurant's orders, and a full profile per customer.
// CRM.render(container, restaurant) — owners only (the server checks too).
(function () {
  const esc = s => App.esc(s == null ? '' : String(s));
  const LX = (a, b) => (App.lang === 'ar' ? a : b);
  const TY = { car: '🚗', table: '🍽', pickup: '🛍', counter: '🧾' };
  let cache = null, q = '', sort = 'last', R = null, host = null;

  const fmtD = iso => iso ? new Date(iso).toLocaleDateString(App.lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const ago = iso => { const d = Math.floor((Date.now() - new Date(iso)) / 864e5); return d <= 0 ? LX('اليوم', 'today') : d === 1 ? LX('أمس', 'yesterday') : LX(`قبل ${d} يوم`, `${d} days ago`); };
  const wa = p => { let ph = String(p || '').replace(/[^\d+]/g, ''); if (ph.startsWith('+')) return ph.slice(1); if (ph.startsWith('00')) return ph.slice(2); ph = ph.replace(/^0+/, ''); return ph.length <= 8 ? '968' + ph : ph; };
  const money = v => App.money(v, R.currency);
  const css = `<style id="crm-css">
    .crm-k{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:14px}.crm-k .card{margin:0;padding:16px}.crm-k .l{color:var(--muted);font-size:.85rem}.crm-k b{display:block;font-size:1.6rem;margin-top:4px}
    .crm-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px}.crm-bar input{flex:1;min-width:180px}.crm-bar select{width:auto}
    .crm-row{display:grid;grid-template-columns:1.6fr 1.1fr .6fr .9fr .9fr;gap:10px;align-items:center;padding:12px 10px;border-bottom:1px solid var(--line);cursor:pointer;border-radius:12px}
    .crm-row:hover{background:#F7F3EE}.crm-row.h{cursor:default;color:var(--muted);font-size:.8rem;font-weight:700}.crm-row.h:hover{background:none}
    .crm-av{width:42px;height:42px;border-radius:50%;background:var(--brand-soft);color:var(--brand);display:grid;place-items:center;font-weight:800;flex:none}
    .crm-plate{display:inline-block;border:2px solid var(--ink);border-radius:6px;padding:0 6px;font-weight:700;font-size:.8rem;direction:ltr}
    .crm-tag{display:inline-block;border-radius:999px;padding:1px 9px;font-size:.72rem;font-weight:700;margin-inline-start:6px}
    .crm-bg{position:fixed;inset:0;background:rgba(28,26,23,.45);z-index:80;display:flex;justify-content:flex-end}
    .crm-pane{background:var(--bg,#FBF7F2);width:min(100vw,520px);height:100%;overflow:auto;padding:22px;box-sizing:border-box;box-shadow:-20px 0 50px rgba(0,0,0,.15)}
    .crm-st{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.crm-st div{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px}.crm-st span{display:block;color:var(--muted);font-size:.78rem}.crm-st b{font-size:1.15rem}
    .crm-sec{background:#fff;border:1px solid var(--line);border-radius:16px;padding:14px;margin-top:12px}.crm-sec h3{margin:0 0 8px;font-size:1rem}
    .crm-o{padding:9px 0;border-bottom:1px solid var(--line)}.crm-o:last-child{border:0}
    @media(max-width:760px){.crm-k{grid-template-columns:1fr 1fr}.crm-row{grid-template-columns:1fr auto}.crm-row .hm{display:none}.crm-row.h{display:none}}
  </style>`;
  function seg(c) {
    const days = (Date.now() - new Date(c.last_at)) / 864e5;
    if (c.orders >= 10 || Number(c.spent) >= 50) return ['VIP', '#FEF3C7', '#92400E'];
    if (days > 30 && c.orders > 1) return [LX('ما رجع', 'Lapsed'), '#FDE8E6', '#B42318'];
    if (c.orders === 1) return [LX('جديد', 'New'), '#E0F2FE', '#075985'];
    return [LX('دائم', 'Regular'), '#DCF2E4', '#2F7D4F'];
  }
  async function render(el, restaurant) {
    host = el; R = restaurant;
    if (!document.getElementById('crm-css')) document.head.insertAdjacentHTML('beforeend', css);
    el.innerHTML = '<div class="spinner"></div>';
    const { data, error } = await sb.rpc('crm_customers', { p_restaurant: R.id });
    if (host !== el) return;
    if (error) { el.innerHTML = `<div class="empty">${esc(App.errMsg(error))}</div>`; return; }
    cache = data || []; draw();
  }
  function draw() {
    const all = cache, month = Date.now() - 30 * 864e5;
    const back = all.filter(c => c.orders > 1).length, fresh = all.filter(c => new Date(c.first_at) >= month).length, spent = all.reduce((a, c) => a + Number(c.spent), 0);
    const s = q.trim().toLowerCase().replace(/\s+/g, '');
    let list = all.filter(c => !s || (String(c.name || '') + c.phone + (c.plate || '')).toLowerCase().replace(/\s+/g, '').includes(s));
    list = list.slice().sort((a, b) => sort === 'orders' ? b.orders - a.orders : sort === 'spent' ? b.spent - a.spent : new Date(b.last_at) - new Date(a.last_at));
    host.innerHTML = `
      <div class="crm-k">
        <div class="card"><div class="l">${LX('العملاء', 'Customers')}</div><b class="num">${all.length}</b></div>
        <div class="card"><div class="l">${LX('رجعوا أكثر من مرة', 'Came back')}</div><b class="num">${all.length ? Math.round(back / all.length * 100) : 0}%</b></div>
        <div class="card"><div class="l">${LX('جداد آخر 30 يوم', 'New, last 30 days')}</div><b class="num">${fresh}</b></div>
        <div class="card"><div class="l">${LX('متوسط صرف العميل', 'Avg spend per customer')}</div><b class="num">${money(all.length ? spent / all.length : 0)}</b></div>
      </div>
      <div class="card">
        <div class="crm-bar"><input id="crmQ" placeholder="${LX('ابحث بالاسم أو الرقم أو لوحة السيارة…', 'Search name, phone or car plate…')}" value="${esc(q)}">
          <select id="crmS"><option value="last" ${sort === 'last' ? 'selected' : ''}>${LX('آخر زيارة', 'Last visit')}</option><option value="orders" ${sort === 'orders' ? 'selected' : ''}>${LX('الأكثر طلباً', 'Most orders')}</option><option value="spent" ${sort === 'spent' ? 'selected' : ''}>${LX('الأكثر صرفاً', 'Top spenders')}</option></select>
          ${all.length ? `<button class="btn sm" id="crmCsv">⬇ Excel</button>` : ''}</div>
        <div class="crm-row h"><span>${LX('العميل', 'Customer')}</span><span>${LX('السيارة', 'Car')}</span><span>${LX('طلبات', 'Orders')}</span><span>${LX('صرف', 'Spent')}</span><span>${LX('آخر زيارة', 'Last visit')}</span></div>
        ${list.slice(0, 300).map(c => { const g = seg(c); return `<div class="crm-row" data-k="${esc(c.k)}">
          <div class="row" style="gap:10px;min-width:0"><span class="crm-av">${esc((c.name || '#').trim().charAt(0))}</span><div style="min-width:0"><b>${esc(c.name || LX('بدون اسم', 'No name'))}</b><span class="crm-tag" style="background:${g[1]};color:${g[2]}">${g[0]}</span><div class="small muted"><span dir="ltr">${esc(c.phone)}</span></div></div></div>
          <div class="hm">${c.plate ? `<span class="crm-plate">${esc(c.plate)}</span> <span class="small muted">${esc([c.color, c.make].filter(Boolean).join(' · '))}</span>` : '<span class="muted">—</span>'}</div>
          <div class="hm num"><b>${c.orders}</b></div><div class="hm num">${money(c.spent)}</div>
          <div class="small">${ago(c.last_at)}</div></div>`; }).join('') || `<div class="empty small">${all.length ? LX('ما في نتائج', 'No matches') : LX('لسا ما في عملاء. بيظهروا هون من أول طلب فيه رقم جوال.', 'No customers yet. They show up here from the first order with a phone number.')}</div>`}
        ${list.length > 300 ? `<div class="small muted" style="padding:10px">${LX('عم نعرض أول 300، استعمل البحث', 'Showing the first 300, use search')}</div>` : ''}
      </div>`;
    const qi = host.querySelector('#crmQ');
    qi.oninput = e => { q = e.target.value; clearTimeout(window._crmT); window._crmT = setTimeout(() => { draw(); const n = host.querySelector('#crmQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
    host.querySelector('#crmS').onchange = e => { sort = e.target.value; draw(); };
    const csv = host.querySelector('#crmCsv'); if (csv) csv.onclick = () => {
      const rows = [[LX('الاسم', 'Name'), LX('الجوال', 'Phone'), LX('السيارة', 'Car plate'), LX('اللون', 'Colour'), LX('النوع', 'Make'), LX('الطلبات', 'Orders'), LX('الصرف', 'Spent'), LX('أول طلب', 'First order'), LX('آخر طلب', 'Last order')]]
        .concat(all.map(c => [c.name || '', c.phone, c.plate || '', c.color || '', c.make || '', c.orders, c.spent, fmtD(c.first_at), fmtD(c.last_at)]));
      const blob = new Blob(['﻿' + rows.map(r => r.map(x => '"' + String(x).replace(/"/g, '""') + '"').join(',')).join('\n')], { type: 'text/csv' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `customers-${R.slug}.csv`; a.click();
    };
    host.querySelectorAll('.crm-row[data-k]').forEach(r => r.onclick = () => profile(all.find(c => c.k === r.dataset.k)));
  }
  async function profile(c) {
    const bg = document.createElement('div'); bg.className = 'crm-bg';
    bg.innerHTML = `<div class="crm-pane"><div class="spinner"></div></div>`; document.body.appendChild(bg);
    const close = () => bg.remove(); bg.onclick = e => { if (e.target === bg) close(); };
    const onKey = e => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } }; document.addEventListener('keydown', onKey);
    const { data: p, error } = await sb.rpc('crm_customer', { p_restaurant: R.id, p_key: c.k });
    const pane = bg.querySelector('.crm-pane');
    if (error) { pane.innerHTML = `<div class="empty">${esc(App.errMsg(error))}</div>`; return; }
    const g = seg(c), hrs = Object.entries(p.by_hour || {}).sort((a, b) => b[1] - a[1]), peak = hrs.length ? Number(hrs[0][0]) : null;
    const hr = h => new Date(2000, 0, 1, h).toLocaleTimeString(App.lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { hour: 'numeric', hour12: true });
    const days = Math.max(1, Math.round((new Date(p.last_at) - new Date(p.first_at)) / 864e5)), every = p.orders > 1 ? Math.max(1, Math.round(days / (p.orders - 1))) : null;
    pane.innerHTML = `
      <div class="row spread"><button class="btn ghost sm" id="crmX">✕</button></div>
      <div class="row" style="gap:14px;margin:6px 0 14px"><span class="crm-av" style="width:64px;height:64px;font-size:1.6rem">${esc((c.name || '#').trim().charAt(0))}</span>
        <div><h2 style="margin:0">${esc(c.name || LX('بدون اسم', 'No name'))}<span class="crm-tag" style="background:${g[1]};color:${g[2]}">${g[0]}</span></h2><div class="muted"><span dir="ltr">${esc(c.phone)}</span></div></div></div>
      <div class="row" style="gap:8px;margin-bottom:12px"><a class="btn primary grow" target="_blank" rel="noopener" href="https://wa.me/${wa(c.phone)}">💬 ${LX('واتساب', 'WhatsApp')}</a><a class="btn grow" href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ''))}">📞 ${LX('اتصال', 'Call')}</a></div>
      <div class="crm-st">
        <div><span>${LX('الطلبات', 'Orders')}</span><b class="num">${p.orders}</b></div><div><span>${LX('الصرف', 'Spent')}</span><b class="num">${money(p.spent)}</b></div><div><span>${LX('متوسط الطلب', 'Avg order')}</span><b class="num">${money(p.orders ? p.spent / p.orders : 0)}</b></div>
        <div><span>${LX('أول زيارة', 'First visit')}</span><b style="font-size:.95rem">${fmtD(p.first_at)}</b></div><div><span>${LX('آخر زيارة', 'Last visit')}</span><b style="font-size:.95rem">${ago(p.last_at)}</b></div><div><span>${LX('بيرجع كل', 'Comes every')}</span><b style="font-size:.95rem">${every ? LX(`${every} يوم`, `${every} days`) : '—'}</b></div>
      </div>
      ${(p.cars || []).length ? `<div class="crm-sec"><h3>🚗 ${LX('سياراته', 'Cars')}</h3>${p.cars.map(x => `<div class="row" style="gap:10px;padding:4px 0"><span class="crm-plate" style="font-size:.95rem">${esc(x.plate)}</span><span>${esc([x.color, x.make].filter(Boolean).join(' · '))}</span><span class="small muted">${x.n}×</span></div>`).join('')}</div>` : ''}
      <div class="crm-sec"><h3>❤️ ${LX('أكثر شي بيطلبه', 'Favourites')}</h3>${(p.favorites || []).map((x, i) => `<div class="row spread" style="padding:5px 0"><span><b style="color:var(--brand)">${i + 1}.</b> ${esc(App.L(x, 'name'))}</span><span class="small muted">${x.qty}× · ${LX(`بـ ${x.times} طلب`, `in ${x.times} orders`)}</span></div>`).join('') || '<span class="muted small">—</span>'}
        ${peak != null ? `<div class="small" style="margin-top:8px;color:var(--brand);font-weight:700">⏰ ${LX('غالباً بيطلب حوالي الساعة', 'Usually orders around')} ${hr(peak)}</div>` : ''}</div>
      <div class="crm-sec"><h3>🧾 ${LX('آخر طلباته', 'Recent orders')}</h3>${(p.recent || []).map(o => `<div class="crm-o"><div class="row spread"><b>${TY[o.order_type] || '🧾'} #${o.order_number}</b><b class="num">${money(o.total)}</b></div><div class="small muted">${fmtD(o.created_at)} · ${esc(o.items || '')}</div></div>`).join('')}</div>`;
    pane.querySelector('#crmX').onclick = close;
  }
  window.CRM = { render };
})();
