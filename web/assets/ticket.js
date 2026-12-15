// Kitchen tickets and customer receipts for thermal printers (80 mm or 58 mm), printed through the browser.
// Ticket.print([{ order, kind: 'kitchen' | 'receipt' }], restaurant, cfg)
(function () {
  const esc = s => App.esc(s == null ? '' : String(s));
  const LX = (a, b) => (App.lang === 'ar' ? a : b);
  const money = (v, c) => App.money(v, c);
  const TYPE = { car: ['🚗', 'سيارة', 'Car'], table: ['🍽', 'طاولة', 'Table'], pickup: ['🛍', 'استلام', 'Pickup'], counter: ['🧾', 'كاونتر', 'Counter'] };

  function css(cfg) {
    const w = cfg.paper === 58 ? 48 : 72, big = cfg.size === 'large' ? 1.2 : 1;
    return `<style id="tk-css">${RX_CSS}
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
  function kitchen(o, R, cfg) {
    const paid = o.payment_status === 'paid', meth = o.payment_method === 'card' ? LX('بطاقة', 'Card') : o.payment_method === 'cash' ? LX('نقدي', 'Cash') : '';
    return `<div class="rx kt${cfg && cfg.paper === 58 ? ' w58' : ''}" dir="${App.lang === 'ar' ? 'rtl' : 'ltr'}">
      ${R.logo_url ? `<img class="logo" style="width:16mm;height:16mm" src="${esc(R.logo_url)}" alt="">` : ''}
      <div class="nm" style="font-size:15px">${esc(App.L(R, 'name'))}</div>
      <div class="ttl">${LX('تذكرة المطبخ', 'Kitchen ticket')}</div>
      <div style="text-align:center;font-size:${cfg && cfg.size === 'large' ? 46 : 38}px;font-weight:700;line-height:1.05;direction:ltr">#${esc(o.order_number)}</div>
      <div style="text-align:center;margin:1.5mm 0">${source(o)}</div>
      ${o.scheduled_for ? `<div class="st">⏰ ${LX('موعد الاستلام', 'Pickup at')} ${esc(when(o.scheduled_for, R.timezone))}</div>` : ''}
      <div class="sub">${esc(dt(o.created_at, R.timezone, 'date'))} · ${esc(dt(o.created_at, R.timezone, 'time'))}</div>
      <table><thead><tr><th class="q">${LX('الكمية', 'Qty')}</th><th>${LX('الصنف', 'Item')}</th></tr></thead><tbody>
        ${lines(o).map(i => `<tr><td class="q" style="font-size:16px">${i.qty}</td><td style="font-size:15px">${esc(App.L(i, 'name'))}${i.options && i.options.length ? `<div class="op" style="font-size:12px;color:#000">${esc(App.optsGroup(i.options).join(' · '))}</div>` : ''}${i.note ? `<div class="op" style="font-size:12px;color:#000;font-weight:700">✎ ${esc(i.note)}</div>` : ''}</td></tr>`).join('')}
      </tbody></table>
      ${o.notes ? `<div class="st" style="text-align:start;padding:1mm 2mm">✎ ${esc(o.notes)}</div>` : ''}
      ${o.customer_name || o.customer_phone ? `<div class="r" style="margin-top:1.5mm"><span>${LX('الزبون', 'Customer')}</span><span>${[esc(o.customer_name || ''), o.customer_phone ? esc(o.customer_phone) : ''].filter(Boolean).join(' · ')}</span></div>` : ''}
      ${o.check_open ? '' : `<div class="grand" style="font-size:14px"><span>${paid ? LX('مدفوع ✓', 'PAID ✓') : LX('الدفع عند الاستلام', 'Pay on pickup')}${meth ? ' · ' + meth : ''}</span><span>${money(o.total, o.currency || R.currency)}</span></div>`}
      <div class="dm"><b>${LX('شكراً لاستخدامكم درايف منيو', 'Thank you for using DriveMenu')}</b><span dir="ltr">www.drivemenu.app</span></div>
    </div>`;
  }
  // Customer receipt: one design for the cashier screen and the POS.
  const RX_CSS = `
    @font-face{font-family:RxF;src:url(/assets/fonts/Tajawal-Medium.woff) format('woff');font-weight:500}
    @font-face{font-family:RxF;src:url(/assets/fonts/Tajawal-Bold.woff) format('woff');font-weight:700}
    .rx{width:72mm;box-sizing:border-box;padding:3mm 3.5mm 6mm;font-family:RxF,Tahoma,sans-serif;color:#000;background:#fff;font-size:12.5px;line-height:1.45;font-weight:500;page-break-after:always;break-after:page;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .rx *{box-sizing:border-box}
    .rx .logo{display:block;margin:0 auto 1.5mm;width:22mm;height:22mm;object-fit:contain}
    .rx .nm{font-size:19px;font-weight:700;text-align:center;line-height:1.25}
    .rx .sub{font-size:11px;text-align:center;line-height:1.4}
    .rx .ttl{margin:2.5mm 0 2mm;text-align:center;font-weight:700;font-size:12.5px;border-top:1.5px solid #000;border-bottom:1.5px solid #000;padding:1mm 0}
    .rx .ono{display:flex;justify-content:space-between;align-items:center;margin-bottom:1.5mm}
    .rx .ono b{font-size:22px;font-weight:700;line-height:1;direction:ltr}
    .rx .meta{display:grid;grid-template-columns:1fr 1fr;gap:1.2mm 3mm;font-size:11.5px;font-weight:700}
    .rx .meta .k{display:block;font-size:10px;font-weight:500;color:#444}
    .rx .meta .w{grid-column:1/-1}
    .rx .src{font-size:16px;font-weight:700}
    .rx .box{border:1.5px solid #000;border-radius:1.5mm;padding:.5mm 2mm;font-weight:700;margin:1mm auto;display:inline-block}
    .rx .plate{display:inline-block;border:1.5px solid #000;border-radius:3px;padding:0 4px;direction:ltr}
    .rx table{width:100%;border-collapse:collapse;margin-top:2.5mm}
    .rx th{font-size:10.5px;font-weight:700;border-top:1.5px solid #000;border-bottom:1.5px solid #000;padding:.8mm 0;text-align:start}
    .rx td{padding:1.3mm 0;vertical-align:top;border-bottom:1px dashed #999;font-weight:700}
    .rx .q,.rx th.q{width:11mm;text-align:center}
    .rx .p{width:17mm;text-align:end;white-space:nowrap;direction:ltr}
    .rx th.p{direction:inherit}
    .rx .op{font-size:10.5px;font-weight:500;color:#333}
    .rx .tot{margin-top:2mm}
    .rx .r{display:flex;justify-content:space-between;gap:3mm;padding:.5mm 0}
    .rx .r span:last-child{direction:ltr;white-space:nowrap}
    .rx .grand{display:flex;justify-content:space-between;align-items:center;background:#000;color:#fff;font-weight:700;font-size:16px;padding:1.6mm 2.5mm;margin:2mm 0 1.5mm;border-radius:1.5mm}
    .rx .grand span:last-child{direction:ltr}
    .rx .st{text-align:center;font-weight:700;border:1.5px solid #000;border-radius:1.5mm;padding:.8mm 0;margin-top:1.5mm}
    .rx .thx{text-align:center;font-weight:700;font-size:13px;margin-top:3.5mm}
    .rx .dm{text-align:center;font-size:10.5px;margin-top:3mm;border-top:1px dashed #000;padding-top:2mm;line-height:1.5}
    .rx .dm b{display:block;font-size:11.5px}
    .rx.w58{width:48mm;padding:2mm 2mm 5mm;font-size:11px}
    .rx.w58 .nm{font-size:16px}.rx.w58 .grand{font-size:14px}.rx.w58 .p{width:14mm}.rx.w58 .meta{grid-template-columns:1fr}
  `;
  function dt(iso, tz, part) {
    const o = part === 'date' ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { hour: 'numeric', minute: '2-digit', hour12: true };
    return new Date(iso || Date.now()).toLocaleString(App.lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', Object.assign({ timeZone: tz || 'Asia/Muscat' }, o));
  }
  // m: { number, created_at, type, detail, customer, cashier, lines:[{qty,name,opts,note,total}], subtotal, discount, discountLabel, total, vat, rate, payRows:[[label,value]], status }
  function receiptDoc(m, R, paper) {
    const cur = R.currency || 'OMR', mo = v => money(v, cur), n3 = v => Number(v || 0).toFixed(['OMR', 'KWD', 'BHD', 'JOD'].includes(cur) ? 3 : 2);
    const addr = App.L(R, 'address');
    return `<div class="rx${paper === 58 ? ' w58' : ''}" dir="${App.lang === 'ar' ? 'rtl' : 'ltr'}">
      ${R.logo_url ? `<img class="logo" src="${esc(R.logo_url)}" alt="">` : ''}
      <div class="nm">${esc(App.L(R, 'name'))}</div>
      ${addr ? `<div class="sub">${esc(addr)}</div>` : ''}
      ${R.phone ? `<div class="sub">${LX('هاتف', 'Tel')} <span dir="ltr">${esc(R.phone)}</span></div>` : ''}
      ${R.vat_number ? `<div class="sub">${LX('الرقم الضريبي', 'VAT No.')} <span dir="ltr">${esc(R.vat_number)}</span></div>` : ''}
      <div class="ttl">${R.vat_number ? LX('فاتورة ضريبية مبسطة', 'Simplified Tax Invoice') : LX('فاتورة', 'Receipt')}</div>
      <div class="ono"><span>${LX('رقم الطلب', 'Order No.')}</span><b>#${esc(m.number)}</b></div>
      <div class="meta">
        <div><span class="k">${LX('التاريخ', 'Date')}</span>${esc(dt(m.created_at, R.timezone, 'date'))}</div>
        <div><span class="k">${LX('الوقت', 'Time')}</span>${esc(dt(m.created_at, R.timezone, 'time'))}</div>
        ${m.type ? `<div${m.detail ? '' : ' class="w"'}><span class="k">${LX('نوع الطلب', 'Order type')}</span>${m.type}</div>` : ''}
        ${m.detail ? `<div><span class="k">${m.detailLabel || ''}</span>${m.detail}</div>` : ''}
        ${m.customer ? `<div class="w"><span class="k">${LX('الزبون', 'Customer')}</span>${m.customer}</div>` : ''}
        ${m.cashier ? `<div class="w"><span class="k">${LX('الكاشير', 'Cashier')}</span>${esc(m.cashier)}</div>` : ''}
      </div>
      <table><thead><tr><th>${LX('الصنف', 'Item')}</th><th class="q">${LX('الكمية', 'Qty')}</th><th class="p">${LX('المبلغ', 'Amount')}</th></tr></thead><tbody>
        ${m.lines.map(l => `<tr><td>${esc(l.name)}${l.opts ? `<div class="op">${esc(l.opts)}</div>` : ''}${l.note ? `<div class="op">✎ ${esc(l.note)}</div>` : ''}</td><td class="q">${l.qty}</td><td class="p">${n3(l.total)}</td></tr>`).join('')}
      </tbody></table>
      <div class="tot">
        <div class="r"><span>${LX('المجموع', 'Subtotal')}</span><span>${mo(m.subtotal)}</span></div>
        ${Number(m.discount) ? `<div class="r"><span>${LX('الخصم', 'Discount')}${m.discountLabel ? ' · ' + esc(m.discountLabel) : ''}</span><span>−${mo(m.discount)}</span></div>` : ''}
        ${m.vat ? `<div class="r"><span>${LX('ضريبة القيمة المضافة', 'VAT')} ${m.rate ? m.rate + '%' : ''} ${R.vat_inclusive === false ? '' : `(${LX('شاملة', 'incl.')})`}</span><span>${mo(m.vat)}</span></div>` : ''}
      </div>
      <div class="grand"><span>${LX('الإجمالي', 'Total')}</span><span>${mo(m.total)}</span></div>
      ${(m.payRows || []).map(([a, b]) => `<div class="r"><span>${a}</span><span>${b}</span></div>`).join('')}
      ${m.status ? `<div class="st">${m.status}</div>` : ''}
      <div class="thx">${esc(R.receipt_footer || LX('شكراً لزيارتكم', 'Thank you for your visit'))}</div>
      <div class="dm"><b>${LX('شكراً لاستخدامكم درايف منيو', 'Thank you for using DriveMenu')}</b><span dir="ltr">www.drivemenu.app</span></div>
    </div>`;
  }
  function receipt(o, R, cfg) {
    const rate = Number(R.vat_rate || 0), vat = o.vat_amount != null ? Number(o.vat_amount) : (rate ? o.total * rate / (100 + rate) : 0);
    const ty = o.order_type || 'car', T = TYPE[ty] || TYPE.car, cur = o.currency || R.currency;
    let detail = '', detailLabel = '';
    if (ty === 'car') { detailLabel = LX('السيارة', 'Car'); detail = [o.car_plate ? `<span class="plate">${esc(o.car_plate)}</span>` : '', esc([o.car_color, o.car_make].filter(Boolean).join(' · ')), o.parking_spot ? 'P ' + esc(o.parking_spot) : ''].filter(Boolean).join(' '); }
    else if (ty === 'table' && o.table_label) { detailLabel = LX('الطاولة', 'Table'); detail = esc(o.table_label); }
    else if (o.table_label) { detailLabel = LX('رقم', 'Ref'); detail = esc(o.table_label); }
    const paid = o.payment_status === 'paid', meth = o.payment_method === 'card' ? LX('بطاقة', 'Card') : o.payment_method === 'cash' ? LX('نقدي', 'Cash') : '';
    const m = {
      number: o.order_number, created_at: o.created_at, type: LX(T[1], T[2]), detail, detailLabel,
      customer: [esc(o.customer_name || o.check_name || ''), o.customer_phone ? `<span dir="ltr">${esc(o.customer_phone)}</span>` : ''].filter(Boolean).join(' · '),
      lines: lines(o).map(i => ({ qty: i.qty, name: App.L(i, 'name'), opts: i.options && i.options.length ? App.optsGroup(i.options).join(' · ') : '', note: i.note, total: i.line_total ?? i.unit_price * i.qty })),
      subtotal: o.subtotal ?? o.total, discount: o.discount, discountLabel: o.coupon_code, total: o.total, vat, rate,
      payRows: meth ? [[LX('طريقة الدفع', 'Payment'), meth]] : [],
      status: paid ? LX('مدفوع ✓', 'PAID ✓') : o.check_open ? LX('فاتورة مفتوحة', 'Open bill') : LX('الدفع عند الاستلام', 'Pay on pickup')
    };
    return receiptDoc(m, Object.assign({}, R, { currency: cur }), cfg && cfg.paper);
  }
  async function ready(root, ms) {
    const imgs = [...root.querySelectorAll('img')].filter(im => !im.complete);
    const fonts = root.ownerDocument.fonts ? Promise.all([root.ownerDocument.fonts.load('500 12px RxF'), root.ownerDocument.fonts.load('700 12px RxF')]).catch(() => {}) : null;
    await Promise.race([Promise.all([...imgs.map(im => new Promise(r => { im.onload = im.onerror = r; })), fonts]), new Promise(r => setTimeout(r, ms || 2500))]);
  }
  function print(jobs, R, cfg) {
    if (!jobs.length) return;
    let area = document.getElementById('printArea');
    if (!area) { area = document.createElement('div'); area.id = 'printArea'; document.body.appendChild(area); }
    const old = document.getElementById('tk-css'); if (old) old.remove();
    document.head.insertAdjacentHTML('beforeend', css(cfg));
    area.className = ''; area.innerHTML = jobs.map(j => j.kind === 'receipt' ? receipt(j.order, R, cfg) : kitchen(j.order, R, cfg)).join('');
    ready(area).then(() => window.print());
  }
  // per-device settings
  const DEF = { auto: 'off', kitchen: 1, receipt: 0, paper: 80, size: 'normal' };
  function cfg(rid, R) { const base = Object.assign({}, DEF, R && R.print_auto ? { auto: R.print_auto } : {}); try { return Object.assign(base, JSON.parse(localStorage.getItem('print-cfg-' + rid) || '{}')); } catch (e) { return base; } }
  function saveCfg(rid, c) { try { localStorage.setItem('print-cfg-' + rid, JSON.stringify(c)); } catch (e) {} }
  // what this device already printed (so a reload doesn't print again)
  function printedKey(o) { return o.id + (o.check_open ? ':' + [...new Set(lines(o).map(i => i.round || 1))].join('-') : ''); }
  function printed(rid) { try { return JSON.parse(localStorage.getItem('printed-' + rid) || '{}'); } catch (e) { return {}; } }
  function markPrinted(rid, keys) {
    const m = printed(rid), now = Date.now(); keys.forEach(k => m[k] = now);
    Object.keys(m).forEach(k => { if (now - m[k] > 2 * 864e5) delete m[k]; });
    try { localStorage.setItem('printed-' + rid, JSON.stringify(m)); } catch (e) {}
  }
  window.Ticket = { print, kitchen, receipt, receiptDoc, ready, RX_CSS, cfg, saveCfg, printedKey, printed, markPrinted, lines };
})();
