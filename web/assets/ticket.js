// Kitchen tickets and customer receipts for thermal printers (80 mm or 58 mm), printed through the browser.
// Ticket.print([{ order, kind: 'kitchen' | 'receipt' }], restaurant, cfg)
(function () {
  const esc = s => App.esc(s == null ? '' : String(s));
  const LX = (a, b) => (App.lang === 'ar' ? a : b);
  const money = (v, c) => App.money(v, c);
  const TYPE = { car: ['🚗', 'سيارة', 'Car'], table: ['🍽', 'طاولة', 'Table'], pickup: ['🛍', 'استلام', 'Pickup'], counter: ['🧾', 'كاونتر', 'Counter'] };

  function css(cfg) {
    const w = cfg.paper === 58 ? 48 : 72, big = cfg.size === 'large' ? 1.2 : 1;
    return `<style id="tk-css">
      #printArea{display:none}
      @media print{
        @page{size:${cfg.paper === 58 ? 58 : 80}mm auto;margin:0}
        html,body{background:#fff!important}
        body>*:not(#printArea){display:none!important}
        #printArea{display:block!important;position:static!important;inset:auto!important}
        .tk{width:${w}mm;padding:2mm 3mm 4mm;box-sizing:border-box;font-family:system-ui,'Segoe UI',Tahoma,sans-serif;color:#000;font-size:${13 * big}px;line-height:1.35;page-break-after:always;break-after:page}
        .tk .c{text-align:center}.tk .hr{border-top:1px dashed #000;margin:5px 0}.tk .hr2{border-top:2px solid #000;margin:5px 0}
        .tk .num{font-size:${34 * big}px;font-weight:800;line-height:1.05}
        .tk .src{font-size:${16 * big}px;font-weight:800}
        .tk .plate{display:inline-block;border:2px solid #000;border-radius:4px;padding:0 6px;font-weight:800;direction:ltr}
        .tk .it{font-size:${15 * big}px;font-weight:700;padding:2px 0}
        .tk .op{font-size:${12.5 * big}px;font-weight:500;padding-inline-start:${22 * big}px}
        .tk .nt{font-size:${12.5 * big}px;font-weight:800;padding-inline-start:${22 * big}px}
        .tk .row{display:flex;justify-content:space-between;gap:6px}
        .tk .box{border:2px solid #000;border-radius:4px;padding:3px 6px;font-weight:800;margin:4px 0}
        .tk .sm{font-size:${11 * big}px}
      }</style>`;
  }
  function when(iso, tz) {
    const d = new Date(iso);
    return d.toLocaleString(App.lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', { timeZone: tz || 'Asia/Muscat', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short', hour12: true });
  }
  function lines(o) { return (o.order_items || []).filter(i => !i.voided && (!o.check_open || (i.sent_at && !i.served_at))); }
  function source(o) {
    const ty = o.order_type || 'car', [ic, ar, en] = TYPE[ty] || TYPE.car;
    if (ty === 'car') return `<div class="src">${ic} ${LX(ar, en)}${o.car_plate ? ` <span class="plate">${esc(o.car_plate)}</span>` : ''}</div>
      ${[o.car_color, o.car_make].filter(Boolean).length ? `<div class="src" style="font-weight:700">${esc([o.car_color, o.car_make].filter(Boolean).join(' · '))}</div>` : ''}
      ${o.parking_spot ? `<div class="box">P ${esc(o.parking_spot)}</div>` : ''}`;
    if (ty === 'table') {
      const rounds = o.check_open ? [...new Set(lines(o).map(i => i.round || 1))] : [];
      return `<div class="src">${ic} ${LX(ar, en)} <span class="plate">${esc(o.table_label || '')}</span>${rounds.length ? ` · ${LX('دفعة', 'Round')} ${rounds.join(', ')}` : ''}</div>${o.check_name ? `<div>${esc(o.check_name)}</div>` : ''}`;
    }
    return `<div class="src">${ic} ${LX(ar, en)}${o.table_label ? ` · ${esc(o.table_label)}` : ''}</div>`;
  }
  function itemsHTML(o, withPrice) {
    return lines(o).map(i => `<div class="it ${withPrice ? 'row' : ''}"><span>${i.qty}× ${esc(App.L(i, 'name'))}</span>${withPrice ? `<span>${money(i.line_total ?? i.unit_price * i.qty, o.currency)}</span>` : ''}</div>
      ${i.options && i.options.length ? `<div class="op">${App.optsGroup(i.options).map(esc).join(' · ')}</div>` : ''}${i.note ? `<div class="nt">✎ ${esc(i.note)}</div>` : ''}`).join('');
  }
  function payLine(o) {
    const paid = o.payment_status === 'paid';
    return `<div class="box c">${paid ? LX('مدفوع', 'PAID') + (o.payment_method === 'card' ? ' · ' + LX('بطاقة', 'card') : o.payment_method === 'cash' ? ' · ' + LX('نقدي', 'cash') : '') : (o.check_open ? LX('فاتورة مفتوحة', 'Open bill') : LX('الدفع عند الاستلام', 'Pay on pickup') + (o.payment_method === 'card' ? ' · ' + LX('بطاقة', 'card') : ' · ' + LX('نقدي', 'cash')))} · ${money(o.total, o.currency)}</div>`;
  }
  function kitchen(o, R) {
    return `<div class="tk">
      <div class="c sm">${esc(App.L(R, 'name'))} · ${LX('المطبخ', 'KITCHEN')}</div>
      <div class="c num">#${o.order_number}</div>
      <div class="c">${source(o)}</div>
      ${o.scheduled_for ? `<div class="box c">⏰ ${LX('موعد الاستلام', 'Pickup at')} ${esc(when(o.scheduled_for, R.timezone))}</div>` : ''}
      <div class="c sm">${esc(when(o.created_at, R.timezone))}${o.estimated_minutes ? ` · ⏱ ${o.estimated_minutes} ${LX('د', 'min')}` : ''}</div>
      <div class="hr2"></div>${itemsHTML(o, false)}<div class="hr2"></div>
      ${o.notes ? `<div class="box">✎ ${esc(o.notes)}</div>` : ''}
      ${o.customer_name || o.customer_phone ? `<div>${esc(o.customer_name || '')}${o.customer_phone ? ` · <span dir="ltr">${esc(o.customer_phone)}</span>` : ''}</div>` : ''}
      ${o.check_open ? '' : payLine(o)}
    </div>`;
  }
  function receipt(o, R) {
    const rate = Number(R.vat_rate || 0), vat = o.vat_amount != null ? Number(o.vat_amount) : (rate ? o.total * rate / (100 + rate) : 0);
    return `<div class="tk">
      <div class="c" style="font-size:1.25em;font-weight:800">${esc(App.L(R, 'name'))}</div>
      ${R.phone ? `<div class="c sm" dir="ltr">${esc(R.phone)}</div>` : ''}${R.vat_number ? `<div class="c sm">${LX('الرقم الضريبي', 'VAT no.')} ${esc(R.vat_number)}</div>` : ''}
      <div class="hr"></div>
      <div class="row"><b>${LX('طلب', 'Order')} #${o.order_number}</b><span class="sm">${esc(when(o.created_at, R.timezone))}</span></div>
      <div>${source(o)}</div>
      <div class="hr"></div>${itemsHTML(o, true)}<div class="hr"></div>
      <div class="row"><span>${LX('المجموع', 'Subtotal')}</span><span>${money(o.subtotal, o.currency)}</span></div>
      ${Number(o.discount) ? `<div class="row"><span>${LX('خصم', 'Discount')}${o.coupon_code ? ' · ' + esc(o.coupon_code) : ''}</span><span>−${money(o.discount, o.currency)}</span></div>` : ''}
      <div class="row" style="font-size:1.3em;font-weight:800"><span>${LX('الإجمالي', 'Total')}</span><span>${money(o.total, o.currency)}</span></div>
      ${vat ? `<div class="row sm"><span>${LX('شامل الضريبة', 'Incl. VAT')} ${rate ? rate + '%' : ''}</span><span>${money(vat, o.currency)}</span></div>` : ''}
      ${payLine(o)}
      <div class="c sm" style="margin-top:6px">${esc(R.receipt_footer || LX('شكراً لزيارتكم', 'Thank you!'))}</div>
      <div class="c sm">drivemenu.app</div>
    </div>`;
  }
  function print(jobs, R, cfg) {
    if (!jobs.length) return;
    let area = document.getElementById('printArea');
    if (!area) { area = document.createElement('div'); area.id = 'printArea'; document.body.appendChild(area); }
    const old = document.getElementById('tk-css'); if (old) old.remove();
    document.head.insertAdjacentHTML('beforeend', css(cfg));
    area.className = ''; area.innerHTML = jobs.map(j => j.kind === 'receipt' ? receipt(j.order, R) : kitchen(j.order, R)).join('');
    setTimeout(() => window.print(), 60);
  }
  // per-device settings
  const DEF = { auto: 'off', kitchen: 1, receipt: 0, paper: 80, size: 'normal' };
  function cfg(rid) { try { return Object.assign({}, DEF, JSON.parse(localStorage.getItem('print-cfg-' + rid) || '{}')); } catch (e) { return Object.assign({}, DEF); } }
  function saveCfg(rid, c) { try { localStorage.setItem('print-cfg-' + rid, JSON.stringify(c)); } catch (e) {} }
  // what this device already printed (so a reload doesn't print again)
  function printedKey(o) { return o.id + (o.check_open ? ':' + [...new Set(lines(o).map(i => i.round || 1))].join('-') : ''); }
  function printed(rid) { try { return JSON.parse(localStorage.getItem('printed-' + rid) || '{}'); } catch (e) { return {}; } }
  function markPrinted(rid, keys) {
    const m = printed(rid), now = Date.now(); keys.forEach(k => m[k] = now);
    Object.keys(m).forEach(k => { if (now - m[k] > 2 * 864e5) delete m[k]; });
    try { localStorage.setItem('printed-' + rid, JSON.stringify(m)); } catch (e) {}
  }
  window.Ticket = { print, kitchen, receipt, cfg, saveCfg, printedKey, printed, markPrinted, lines };
})();
