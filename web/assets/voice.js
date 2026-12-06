// Voice ordering for the customer menu (menu.html).
// The customer taps the mic and says the order; each item goes straight into the cart as it is understood.
// Two ways to hear the customer:
//   server  - audio goes to the voice-order edge function (speech-to-text + AI, best for Gulf dialect); used when it is configured
//   browser - the phone's own speech recognition, parsed here by VoiceParse (no keys needed)
// Typing the order into the same box works too. Nothing is ever sent without the customer pressing "send" on the review sheet.
(function () {
  const L = (a, e) => (App.lang === 'ar' ? a : e);

  // ---------- text helpers ----------
  const DIG = { '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4, '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9, '۰': 0, '۱': 1, '۲': 2, '۳': 3, '۴': 4, '۵': 5, '۶': 6, '۷': 7, '۸': 8, '۹': 9 };
  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/[٠-٩۰-۹]/g, d => DIG[d])
      .replace(/[ً-ٰٟـ]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/(\d)\s*[x×]\s*(?=\d)/g, '$1 ')
      .replace(/[×]/g, ' × ')
      .replace(/[،,.!?؟؛:()\[\]{}"'“”«»\-_/\\|+*]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  const strip = w => w.replace(/^(وال|بال|لل|فال|كال|ال|و|ب)(?=.{3,})/, '');
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 1) return 2;
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  function same(t, n) {
    if (t === n) return 2;
    const a = strip(t), b = strip(n);
    if (a === b) return 2;
    if (b.length >= 5 && lev(a, b) <= 1) return 1;
    // plural/dual endings: كوكيز = كوكي, لاتيهين = لاتيه
    if (b.length >= 4 && (a === b + 'ين' || a === b + 'ات' || a === b + 's' || a + 'ز' === b || a === b + 'ز')) return 1;
    return 0;
  }
  const NUMW = {
    'واحد': 1, 'وحده': 1, 'واحده': 1, 'وحدا': 1, 'one': 1, 'a': 1, 'an': 1,
    'اثنين': 2, 'ثنين': 2, 'اثنتين': 2, 'ثنتين': 2, 'اتنين': 2, 'زوج': 2, 'two': 2, 'couple': 2,
    'ثلاث': 3, 'ثلاثه': 3, 'تلاته': 3, 'ثلاثة': 3, 'three': 3, 'اربع': 4, 'اربعه': 4, 'four': 4, 'خمس': 5, 'خمسه': 5, 'five': 5,
    'ست': 6, 'سته': 6, 'six': 6, 'سبع': 7, 'سبعه': 7, 'seven': 7, 'ثمان': 8, 'ثمانيه': 8, 'ثماني': 8, 'eight': 8,
    'تسع': 9, 'تسعه': 9, 'nine': 9, 'عشر': 10, 'عشره': 10, 'ten': 10, 'اطنعش': 12, 'اثنعش': 12, 'اثنا عشر': 12, 'twelve': 12
  };
  const numOf = w => { w = strip(w) === w ? w : w; if (/^\d{1,3}$/.test(w)) return +w; return NUMW[w] || NUMW[strip(w)] || null; };
  const DUAL = /^(كوبين|كاسين|علبتين|حبتين|قطعتين|طلبين|باكيتين|cups?)$/;
  const PIECE = /^(قطع|قطعه|حبه|حبات|حبة|pcs|pieces?|piece)$/;
  const REMOVE = /^(شيل|شيلي|احذف|الغي|لغي|بلاش|امسح|نزل|remove|delete|cancel|drop)$/;
  const FILLER = new Set(['و', 'ابي', 'ابغي', 'ابغى', 'ابا', 'ابى', 'بدي', 'بغيت', 'اريد', 'عطني', 'عطيني', 'هات', 'لو', 'سمحت', 'بليز', 'please', 'i', 'want', 'like', 'id', 'would', 'and', 'also', 'كمان', 'برضو', 'بعد', 'يا', 'ريت', 'اذا', 'ممكن', 'بس', 'واحد', 'the', 'some', 'give', 'me', 'can', 'get', 'have', 'وياه', 'وياها', 'معاه', 'وبعدين', 'ثم', 'حق', 'لي', 'الي', 'عندي', 'طلب', 'طلبي', 'order']);
  const NOTE_HINT = /^(مع|بدون|بلا|زياده|زيادة|قليل|خفيف|ثقيل|بارد|حار|ساخن|سكر|حليب|ثلج|without|with|no|extra|less|light|sugar|milk|ice|hot|cold|شوفان|لوز|ستيفيا|كريمه|صوص|حار)$/;

  const COLORS = [['ابيض', 'أبيض'], ['بيضا', 'أبيض'], ['بيضاء', 'أبيض'], ['اسود', 'أسود'], ['سودا', 'أسود'], ['سوداء', 'أسود'], ['فضي', 'فضي'], ['رصاصي', 'رمادي'], ['رمادي', 'رمادي'], ['احمر', 'أحمر'], ['حمرا', 'أحمر'], ['حمراء', 'أحمر'], ['ازرق', 'أزرق'], ['زرقا', 'أزرق'], ['كحلي', 'كحلي'], ['اخضر', 'أخضر'], ['خضرا', 'أخضر'], ['بني', 'بني'], ['ذهبي', 'ذهبي'], ['بيج', 'بيج'], ['عنابي', 'عنابي'], ['برتقالي', 'برتقالي'], ['اصفر', 'أصفر'], ['صفرا', 'أصفر'], ['white', 'White'], ['black', 'Black'], ['silver', 'Silver'], ['grey', 'Grey'], ['gray', 'Grey'], ['red', 'Red'], ['blue', 'Blue'], ['green', 'Green'], ['brown', 'Brown'], ['gold', 'Gold'], ['beige', 'Beige']];
  const MAKES = [['لاندكروزر', 'Land Cruiser'], ['لاند كروزر', 'Land Cruiser'], ['تويوتا', 'Toyota'], ['كامري', 'Camry'], ['كورولا', 'Corolla'], ['يارس', 'Yaris'], ['برادو', 'Prado'], ['فورتشنر', 'Fortuner'], ['هايلكس', 'Hilux'], ['راف فور', 'RAV4'], ['نيسان', 'Nissan'], ['باترول', 'Patrol'], ['صني', 'Sunny'], ['التيما', 'Altima'], ['لكزس', 'Lexus'], ['هونداي', 'Hyundai'], ['هيونداي', 'Hyundai'], ['النترا', 'Elantra'], ['سوناتا', 'Sonata'], ['توسان', 'Tucson'], ['كيا', 'Kia'], ['هوندا', 'Honda'], ['سيفيك', 'Civic'], ['اكورد', 'Accord'], ['مازدا', 'Mazda'], ['فورد', 'Ford'], ['موستنج', 'Mustang'], ['شفروليه', 'Chevrolet'], ['شيفروليه', 'Chevrolet'], ['شفر', 'Chevrolet'], ['تاهو', 'Tahoe'], ['جي ام سي', 'GMC'], ['يوكن', 'Yukon'], ['جيب', 'Jeep'], ['رنج روفر', 'Range Rover'], ['رينج', 'Range Rover'], ['مرسيدس', 'Mercedes'], ['بي ام دبليو', 'BMW'], ['بي ام', 'BMW'], ['اودي', 'Audi'], ['ميتسوبيشي', 'Mitsubishi'], ['باجيرو', 'Pajero'], ['دودج', 'Dodge'], ['ام جي', 'MG'], ['شانجان', 'Changan'], ['جيلي', 'Geely'], ['هافال', 'Haval'], ['تسلا', 'Tesla'], ['بورش', 'Porsche']];
  const ENMAKES = ['toyota', 'land cruiser', 'camry', 'corolla', 'yaris', 'prado', 'nissan', 'patrol', 'lexus', 'hyundai', 'kia', 'honda', 'mazda', 'ford', 'chevrolet', 'gmc', 'jeep', 'range rover', 'mercedes', 'bmw', 'audi', 'mitsubishi', 'tesla', 'porsche', 'mg'];

  // ---------- parser ----------
  // VoiceParse(text, items, pending) -> { actions: [...], used: bool }
  // actions: {type:'add', id, qty, opts, note} | {type:'remove', id} | {type:'info', field, value} | {type:'answer', choice} | {type:'checkout'} | {type:'clear'}
  function buildIndex(items) {
    const idx = [];
    for (const it of items) {
      for (const nm of [it.name_ar, it.name_en]) {
        const toks = norm(nm).split(' ').filter(w => w && !['و', 'and', '&', 'مع'].includes(w));
        if (toks.length) idx.push({ it, toks });
      }
    }
    return idx;
  }
  function parse(text, items, pending) {
    let s = ' ' + norm(text) + ' ';
    const actions = [];
    // whole-order commands
    if (/ (امسح|فضي|الغي|شيل) (كل|الطلب|السله|الكل)( |$)| (clear|empty) (the )?(cart|order) /.test(s)) actions.push({ type: 'clear' });
    // customer details
    const take = re => { const m = s.match(re); if (m) s = s.replace(m[0], ' '); return m; };
    let m;
    if ((m = take(/ و?(?:رقم(?: الجوال| التلفون| الموبايل)?|جوالي|تلفوني|موبايلي|رقمي|phone(?: number)?|mobile|my number is|number)(?: هو| is)? ((?:\d ?){7,12})/))) actions.push({ type: 'info', field: 'phone', value: m[1].replace(/\D/g, '') });
    else if ((m = take(/ ([79](?: ?\d){7}) /))) actions.push({ type: 'info', field: 'phone', value: m[1].replace(/\D/g, '') });
    if ((m = take(/ و?(?:رقم السياره|رقم سيارتي|رقمها|نمرتها|نمره|النمره|نمرة|لوحه|لوحتي|اللوحه|رقم اللوحه|plate(?: number)?|car number)(?: هو| is)? (\d{1,5})(?: ([a-z]|[ء-ي]{1,2}))?(?: ([a-z]|[ء-ي]))?(?= )/))) actions.push({ type: 'info', field: 'car_plate', value: (m[1] + (m[2] ? ' ' + m[2] : '') + (m[3] ? ' ' + m[3] : '')).toUpperCase() });
    if ((m = take(/ (?:اسمي|انا اسمي|الاسم|باسم|my name is|name is|this is) ([ء-يa-z]{2,})(?: ([ء-يa-z]{2,}))?/))) {
      const stop = /^(رقم|و|جوال|جوالي|سياره|سيارتي|لوحه|and|number|phone|car|ابي|بدي|my)$/;
      const nm = [m[1], m[2]].filter((w, i, a) => w && !stop.test(w) && !stop.test(strip(w)) && !(i === 1 && stop.test(strip(a[0] || '')))).join(' ');
      const orig = String(text).split(/\s+/);
      const nice = nm.split(' ').map(w => orig.find(o => norm(o) === w) || w).join(' ');
      if (nm) actions.push({ type: 'info', field: 'name', value: nice.replace(/\b\w/g, c => c.toUpperCase()) });
    }
    const carCtx = /(سياره|سيارتي|موتر|car|لوحه|plate)/.test(s) || actions.some(a => a.field === 'car_plate');
    for (const [k, v] of MAKES) if (s.includes(' ' + k + ' ')) { actions.push({ type: 'info', field: 'car_make', value: v }); s = s.replace(' ' + k + ' ', ' '); break; }
    for (const k of ENMAKES) if (s.includes(' ' + k + ' ')) { actions.push({ type: 'info', field: 'car_make', value: k.replace(/\b\w/g, c => c.toUpperCase()).replace('Gmc', 'GMC').replace('Bmw', 'BMW').replace('Mg', 'MG') }); s = s.replace(' ' + k + ' ', ' '); break; }
    if (carCtx || actions.some(a => a.field === 'car_make')) for (const [k, v] of COLORS) if (s.includes(' ' + k + ' ')) { actions.push({ type: 'info', field: 'car_color', value: v }); s = s.replace(' ' + k + ' ', ' '); break; }
    s = s.replace(/ (سياره|سيارتي|موتر|car|my car|is|هي|لونها|لون|color) /g, ' ');

    const toks = s.trim() ? s.trim().split(' ') : [];
    // items
    const idx = buildIndex(items);
    const cands = [];
    for (let i = 0; i < toks.length; i++) {
      for (const e of idx) {
        let j = i, k = 0, score = 0, skips = 0;
        while (k < e.toks.length && j < toks.length) {
          const q = same(toks[j], e.toks[k]);
          if (q) { score += q; k++; j++; }
          else if (k > 0 && skips < 1 && FILLER.has(toks[j])) { skips++; j++; }
          else break;
        }
        if (k === e.toks.length) cands.push({ start: i, end: j, it: e.it, score: score + e.toks.length * 3 });
      }
    }
    cands.sort((a, b) => b.score - a.score || (a.end - a.start) - (b.end - b.start));
    const picked = [], taken = new Array(toks.length).fill(false);
    for (const c of cands) {
      let free = true; for (let x = c.start; x < c.end; x++) if (taken[x]) { free = false; break; }
      if (!free) continue;
      for (let x = c.start; x < c.end; x++) taken[x] = true;
      picked.push(c);
    }
    picked.sort((a, b) => a.start - b.start);

    // a pending question (size etc.) answered without naming the item again
    if (pending && !picked.length) {
      const g = (pending.item.options || []).find(x => x.id === pending.groupId);
      const ch = g && matchChoice(g, toks, 0, toks.length).ch;
      if (ch) actions.push({ type: 'answer', choice: ch.id });
    }

    picked.forEach((c, n) => {
      const headFrom = n ? picked[n - 1].end : 0, tailTo = n + 1 < picked.length ? picked[n + 1].start : toks.length;
      const head = toks.slice(headFrom, c.start), used = new Set();
      let qty = null;
      for (let x = head.length - 1; x >= Math.max(0, head.length - 3) && qty == null; x--) {
        if (DUAL.test(head[x])) qty = 2;
        else { const v = numOf(head[x]); if (v && !(PIECE.test(head[x + 1] || ''))) qty = v; }
      }
      if (head.some(w => REMOVE.test(w))) { actions.push({ type: 'remove', id: c.it.id }); return; }
      // after the name: "×2", "2", options, notes
      let x = c.end;
      if (toks[x] === '×' && numOf(toks[x + 1] || '')) { qty = numOf(toks[x + 1]); used.add(x); used.add(x + 1); x += 2; }
      else if (qty == null && numOf(toks[x] || '') && !PIECE.test(toks[x + 1] || '') && /^\d+$/.test(toks[x])) { qty = +toks[x]; used.add(x); }
      if (qty == null) qty = 1;
      const opts = {}, missing = [];
      for (const g of c.it.options || []) {
        if (g.type === 'pieces') { missing.push(g); continue; }
        const r = matchChoice(g, toks, c.end, tailTo, g.type === 'multi');
        r.used.forEach(u => used.add(u));
        if (r.list.length) opts[g.id] = (g.type === 'multi' ? r.list : [r.list[0]]).map(ch => ch.id);
      }
      // what is left after the name becomes a note when it looks like one ("مع سكر", "بدون ثلج")
      const rest = [];
      for (let y = c.end; y < tailTo; y++) if (!used.has(y) && !FILLER.has(toks[y]) && !numOf(toks[y]) && toks[y] !== '×') rest.push(toks[y]);
      const hint = rest.findIndex(w => NOTE_HINT.test(w));
      const note = hint >= 0 ? noteText(text, rest.slice(hint)) : '';
      actions.push({ type: 'add', id: c.it.id, qty: Math.min(qty, 20), opts, note });
    });
    if (/ (خلص|خلصت|خلاص|بس كذا|بس كذا|لا شكرا|no thanks|thats it|بس هيك|هذا كل شي|هذا كلشي|هذا بس|كمل الطلب|ارسل الطلب|ارسل|راجع الطلب|thats all|that is all|done|checkout|send the order) /.test(' ' + norm(text) + ' ')) actions.push({ type: 'checkout' });
    return { actions };
  }
  function matchChoice(g, toks, from, to, many) {
    const list = [], used = new Set();
    for (const ch of g.choices || []) {
      const ctoks = norm(ch.name_ar).split(' ').concat(['|']).concat(norm(ch.name_en || '').split(' ')).filter(Boolean);
      const variants = ctoks.join(' ').split(' | ').map(v => v.split(' ').filter(Boolean));
      const cnum = (norm(ch.name_ar).match(/\d+/) || norm(ch.name_en || '').match(/\d+/) || [])[0];
      let hit = false;
      for (const v of variants) {
        const words = v.filter(w => !PIECE.test(w) && !/^\d+$/.test(w));
        if (!words.length) continue;
        for (let i = from; i < to && !hit; i++) {
          let k = 0, j = i;
          while (k < words.length && j < to && same(toks[j], words[k])) { k++; j++; }
          if (k === words.length) { hit = true; for (let u = i; u < j; u++) used.add(u); }
        }
      }
      if (!hit && cnum) for (let i = from; i < to; i++) { const v = numOf(toks[i]); if (v && String(v) === cnum && (PIECE.test(toks[i + 1] || '') || (g.choices || []).length <= 4)) { hit = true; used.add(i); if (PIECE.test(toks[i + 1] || '')) used.add(i + 1); break; } }
      if (hit) { list.push(ch); if (!many) break; }
    }
    return { list, used, ch: list[0] };
  }
  // keep the customer's own words for the note when we can find them
  function noteText(original, words) {
    const t = words.join(' ').slice(0, 80);
    return t.replace(/^مع /, L('مع ', 'with ')).trim();
  }
  window.VoiceParse = { parse, norm };

  // ---------- UI ----------
  const CSS = `
  .vbtn{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(86px + env(safe-area-inset-bottom));width:max-content;z-index:30;display:flex;align-items:center;gap:10px;padding:10px 20px 10px 12px;border:2px solid var(--brand);border-radius:999px;background:#fff;color:var(--brand-d,#C2410C);font:inherit;font-weight:800;font-size:1rem;box-shadow:0 14px 30px rgba(226,85,43,.25);cursor:pointer}
  .vbtn.solo{bottom:calc(22px + env(safe-area-inset-bottom))}
  .vbtn i{width:34px;height:34px;border-radius:50%;background:var(--brand);color:#fff;display:grid;place-items:center}
  .vbtn.hidden{display:none}
  .vbtn svg{width:19px;height:19px}
  .vbg{position:fixed;inset:0;z-index:60;background:rgba(28,26,23,.45);display:flex;align-items:flex-end;justify-content:center}
  .vbg.hidden{display:none}
  .vs{background:#fff;width:100%;max-width:560px;border-radius:26px 26px 0 0;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;animation:vup .22s ease-out}
  @keyframes vup{from{transform:translateY(40px);opacity:.6}to{transform:none;opacity:1}}
  .vs-h{display:flex;align-items:center;justify-content:space-between;padding:16px 18px 6px}
  .vs-h b{font-size:1.15rem}
  .vs-b{padding:6px 18px 12px;overflow-y:auto;flex:1}
  .vmic{display:block;margin:10px auto 6px;width:96px;height:96px;border-radius:50%;border:0;background:var(--brand);color:#fff;cursor:pointer;position:relative;box-shadow:0 14px 30px rgba(226,85,43,.35)}
  .vmic svg{width:40px;height:40px}
  .vmic.on{background:#C2410C}
  .vmic.on::before,.vmic.on::after{content:'';position:absolute;inset:-10px;border-radius:50%;border:3px solid rgba(226,85,43,.45);animation:vring 1.4s ease-out infinite}
  .vmic.on::after{animation-delay:.7s}
  @keyframes vring{from{transform:scale(.9);opacity:1}to{transform:scale(1.35);opacity:0}}
  .vmic.busy{opacity:.7}
  .vstate{text-align:center;font-weight:700;color:var(--muted);min-height:1.4em;font-size:.95rem}
  .vlevel{height:6px;width:140px;margin:6px auto 0;border-radius:6px;background:#F1EAE1;overflow:hidden}.vlevel i{display:block;height:100%;width:0;background:var(--brand);transition:width .08s}
  .vtx{margin:12px 0 8px;min-height:54px;padding:12px 14px;border-radius:16px;background:#FBF7F2;font-size:1.05rem;line-height:1.7}
  .vtx .int{color:var(--muted)}
  .vtx .ph{color:#B3A99D}
  .vask{background:#FFF4EE;border:1px solid #F7C9B4;border-radius:16px;padding:12px 14px;margin:8px 0}
  .vask b{display:block;margin-bottom:8px}
  .vask .ch{display:flex;flex-wrap:wrap;gap:8px}.vask .ch button{border:1px solid var(--brand);background:#fff;color:var(--brand-d,#C2410C);border-radius:999px;padding:8px 14px;font:inherit;font-weight:800;cursor:pointer}
.vdet{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.vdet span{display:inline-flex;gap:6px;align-items:center;padding:6px 10px;border-radius:999px;background:#F4F1EC;font-size:.85rem;color:var(--muted)}.vdet span.ok{background:#E3F3E8;color:#1F7A45;font-weight:700}.vdet span b{font-weight:800}
  .vlog{display:grid;gap:8px;margin:10px 0}
  .vli{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:#F3FAF5;border:1px solid #D6EEDD;animation:vpop .35s ease-out}
  .vli.info{background:#F4F1EC;border-color:#E8E1D6}.vli.warn{background:#FFF6E5;border-color:#F3DDA9}
  .vli .ck{width:26px;height:26px;border-radius:50%;background:#1F8A4C;color:#fff;display:grid;place-items:center;font-weight:800;flex:none;font-size:.85rem}
  .vli.info .ck{background:#6B6259}.vli.warn .ck{background:#D18A00}
  .vli .tx{flex:1;min-width:0}.vli .tx b{display:block}.vli .tx small{color:var(--muted)}
  .vli .un{border:0;background:none;color:var(--muted);font:inherit;font-weight:700;cursor:pointer;padding:6px}
  @keyframes vpop{0%{transform:scale(.92);opacity:0}60%{transform:scale(1.02);opacity:1}100%{transform:none}}
  .vtype{display:flex;gap:8px;margin-top:6px}.vtype input{flex:1;font:inherit;border:1px solid var(--line);border-radius:12px;padding:11px 12px}.vtype button{border:0;border-radius:12px;padding:0 16px;background:var(--brand);color:#fff;font:inherit;font-weight:800;cursor:pointer}
  .vhint{color:var(--muted);font-size:.88rem;text-align:center;margin:4px 0 0}
  .vs-f{border-top:1px solid var(--line);padding:12px 18px calc(12px + env(safe-area-inset-bottom));display:flex;gap:10px;align-items:center}
  .vs-f .sum{flex:1}.vs-f .sum b{display:block;font-size:1.05rem}.vs-f .sum small{color:var(--muted)}
  .vfly{position:fixed;z-index:70;pointer-events:none;background:var(--brand);color:#fff;font-weight:800;border-radius:999px;padding:6px 12px;font-size:.9rem;transition:transform .6s cubic-bezier(.5,-0.3,.6,1),opacity .6s}
  .vreply{display:flex;gap:10px;align-items:flex-start;margin:10px 0 4px;padding:12px 14px;border-radius:16px;background:#FFF4EE;border:1px solid #F7C9B4;font-weight:800;line-height:1.6;animation:vpop .3s ease-out}
  .vreply[hidden]{display:none}.vreply i{flex:none;width:28px;height:28px;border-radius:50%;background:var(--brand);color:#fff;display:grid;place-items:center}.vreply i svg{width:16px;height:16px}
  .vreply.talking i{animation:vtalk 1s ease-in-out infinite}@keyframes vtalk{50%{transform:scale(1.15)}}
  .vs-h .vh{display:flex;gap:6px;align-items:center}
  .vspk{border:1px solid var(--line);background:#fff;border-radius:999px;padding:6px 10px;display:inline-flex;gap:6px;align-items:center;font:inherit;font-size:.82rem;font-weight:700;color:var(--muted);cursor:pointer}.vspk svg{width:16px;height:16px}.vspk.on{color:var(--brand);border-color:#F7C9B4;background:#FFF4EE}
  .cartbar.bump .btn{animation:vbump .4s}@keyframes vbump{50%{transform:scale(1.06)}}
  `;
  const MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  const STOP = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>';
  let rtOK = false, rt = null, ready = false, server = null, listening = false, pending = null, log = [], rec = null, sr = null, finalText = '', stream = null, levelRaf = 0;
  const SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
  const SPK0 = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>';
  const DG = { segs: 0, sent: 0, dropped: 0, maxRms: 0, ttsOk: 0, ttsFail: 0, local: 0, restarts: 0, errs: [] };
  let talk = true; try { talk = localStorage.getItem('dm-voice-talk') !== '0'; } catch (e) {}
  const VURL = () => (window.APP_CONFIG && APP_CONFIG.SUPABASE_URL) + '/functions/v1/voice-order';
  const el = id => document.getElementById(id);

  function init() {
    if (ready) return; ready = true;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    document.body.insertAdjacentHTML('beforeend', `
      <button class="vbtn hidden" id="vBtn"><i>${MIC}</i><span id="vBtnT"></span></button>
      <div class="vbg hidden" id="vBg"><div class="vs" role="dialog" aria-modal="true">
        <div class="vs-h"><b id="vTitle"></b><div class="vh"><button class="vspk" id="vSpk" type="button"></button><button class="ibtn" id="vClose" aria-label="close">✕</button></div></div>
        <div class="vs-b">
          <button class="vmic" id="vMic" aria-label="mic">${MIC}</button>
          <div class="vstate" id="vState"></div><div class="vlevel" id="vLevel" hidden><i></i></div>
          <div class="vreply" id="vReply" hidden><i>${SPK}</i><span id="vReplyT"></span></div>
          <div class="vtx" id="vTx"></div>
          <div id="vAsk"></div>
          <div class="vdet" id="vDet"></div>
          <div class="vlog" id="vLog"></div>
          <form class="vtype" id="vType"><input id="vIn" autocomplete="off" enterkeyhint="send"><button type="submit" id="vSend"></button></form>
          <p class="vhint" id="vHint"></p>
        </div>
        <div class="vs-f"><div class="sum"><b id="vSum"></b><small id="vSum2"></small></div><button class="btn primary" id="vReview"></button></div>
      </div></div>`);
    el('vBtn').onclick = open;
    el('vClose').onclick = close;
    el('vSpk').onclick = () => { talk = !talk; try { localStorage.setItem('dm-voice-talk', talk ? '1' : '0'); } catch (e) {} if (!talk) hushNow(); paintSpk(); };
    el('vBg').onclick = e => { if (e.target === el('vBg')) close(); };
    el('vMic').onclick = () => (session ? stop() : start());
    el('vType').onsubmit = e => { e.preventDefault(); const v = el('vIn').value.trim(); if (!v) return; el('vIn').value = ''; showText(v, ''); if (server) sendSegment(null, v); else handleText(v); };
    el('vReview').onclick = () => { close(); if (cartCount()) openSheet(); };
    document.addEventListener('langchange', () => { texts(); sync(); });
    texts();
    fetch(VURL(), { headers: { apikey: APP_CONFIG.SUPABASE_KEY } }).then(r => r.ok ? r.json() : null).then(j => { server = !!(j && j.server); rtOK = !!(j && j.realtime); }).catch(() => { server = false; });
  }
  function texts() {
    el('vBtnT').textContent = L('اطلب بصوتك', 'Order by voice');
    el('vTitle').innerHTML = esc(L('اطلب بصوتك', 'Order by voice')) + (window.DM_ENV !== 'prod' ? ' <small style="color:#B3A99D;font-weight:600;font-size:.7rem">v11</small>' : '');
    el('vIn').placeholder = L('أو اكتب طلبك هون…', 'or type your order here…');
    el('vSend').textContent = L('أضف', 'Add');
    el('vHint').textContent = L('مثال: "بدي اثنين سبانش لاتيه وكوكيز نوتيلا 6 قطع، اسمي أحمد ورقمي 91234567"', 'e.g. "Two Spanish lattes and Nutella cookies 6 pieces, my name is Ahmed, number 91234567"');
    el('vReview').textContent = L('راجع الطلب', 'Review order');
    paintSpk();
    if (!listening) setState('');
    paintTx(); paintSum();
  }
  // on the live site the button only shows when the link has ?voice=1 (testing); the test site always shows it
  function enabled() {
    try { if (/[?&]voice=1\b/.test(location.search)) sessionStorage.setItem('dm-voice', '1'); if (/[?&]voice=0\b/.test(location.search)) sessionStorage.removeItem('dm-voice'); } catch (e) {}
    let on = false; try { on = sessionStorage.getItem('dm-voice') === '1'; } catch (e) {}
    return window.DM_ENV !== 'prod' || on;
  }
  function sync() {
    if (!ready) return;
    const show = !!(enabled() && R && R.is_open && canOrder() && items.length);
    el('vBtn').classList.toggle('hidden', !show);
    el('vBtn').classList.toggle('solo', !cartCount());
    paintSum();
  }
  function open() { if (!rtOK) prefetch(); else rtKey(); el('vBg').classList.remove('hidden'); document.body.style.overflow = 'hidden'; paintTx(); paintSum(); paintDet(); if (!log.length && !supportsVoice()) setState(L('الصوت مش مدعوم على هالمتصفح، اكتب طلبك تحت', 'Voice is not supported in this browser, type your order below')); }
  function close() { if (session) stop(); el('vBg').classList.add('hidden'); document.body.style.overflow = ''; }
  function setState(t) { el('vState').textContent = t || (supportsVoice() ? L('اكبس على المايك واحكي طلبك', 'Tap the mic and say your order') : ''); }
  function supportsVoice() { return !!((server && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) || window.SpeechRecognition || window.webkitSpeechRecognition); }
  let lastTx = '', lastInt = '';
  function showText(fin, int) { lastTx = fin; lastInt = int; paintTx(); }
  function paintTx() {
    if (!ready) return;
    el('vTx').innerHTML = lastTx || lastInt ? `${esc(lastTx)} <span class="int">${esc(lastInt)}</span>` : `<span class="ph">${L('كلامك بيطلع هون…', 'Your words appear here…')}</span>`;
  }
  function paintSum() {
    if (!ready) return;
    const n = cartCount();
    el('vSum').innerHTML = n ? `${n} ${L('بالسلة', 'in cart')} · <span class="num">${money(cartTotal())}</span>` : L('السلة فاضية', 'Cart is empty');
    el('vSum2').textContent = n ? L('بتراجع الطلب قبل ما ينرسل', 'You review it before it is sent') : '';
    el('vReview').disabled = !n;
  }

  // ---------- listening (one tap = an open conversation until stop / close) ----------
  // browser engine: the phone's speech recognition, restarted automatically after every pause.
  // server engine: the mic stays open; each phrase (cut at a short silence) is sent on its own while the customer keeps talking.
  let actx = null, session = false, srLang = '', finals = [], restartT = 0, errCount = 0, SRC = null;
  function uiOn(on) { el('vMic').classList.toggle('on', on); el('vMic').innerHTML = on ? STOP : MIC; }
  async function start() {
    session = true; finals = []; errCount = 0; showText('', ''); uiOn(true); listening = true; askCount = {}; asked = null;
    try {
      if (!actx || actx.state === 'closed') actx = new (window.AudioContext || window.webkitAudioContext)();
      actx.resume(); const b = actx.createBuffer(1, 1, 22050), s0 = actx.createBufferSource(); s0.buffer = b; s0.connect(actx.destination); s0.start(0);
    } catch (e) {}
    unlockAudio(); if (!rtOK) prefetch();
    if (server && rtOK && window.RTCPeerConnection && !/[?&]rt=0\b/.test(location.search)) { if (await startRealtime()) return; if (!session) return; }
    if (server) { await startServer(); if (session) showReply(P.hi(), false); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { endSession(L('الصوت مش مدعوم على هالمتصفح، اكتب طلبك تحت', 'Voice is not supported in this browser, type your order below')); return; }
    srLang = App.lang === 'ar' ? 'ar-OM' : 'en-US'; SRC = SR;
    runSR(SR); showReply(P.hi(), false);
  }
  function runSR(SR) {
    if (!session || muted) return;
    sr = new SR(); sr.lang = srLang; sr.interimResults = true; sr.continuous = !/iPhone|iPad|iPod/.test(navigator.userAgent); sr.maxAlternatives = 1;
    sr.onstart = () => setState(L('بسمعك… احكي طلبك براحتك، وكل صنف بينضاف لحاله', 'Listening… keep talking, each item is added as you go'));
    sr.onresult = e => {
      errCount = 0;
      let int = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i], t = (r[0].transcript || '').trim();
        if (!t) continue;
        if (r.isFinal) addFinal(t); else int = t;
      }
      showText(finals.join(' '), int);
    };
    sr.onerror = e => {
      if (e.error === 'language-not-supported' && srLang === 'ar-OM') { srLang = 'ar-SA'; return; }
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { endSession(L('اسمح للمتصفح يستخدم المايك (من إعدادات الموقع) وجرّب مرة ثانية', 'Allow microphone access for this site and try again')); return; }
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      errCount++; if (errCount > 3) endSession(L('الصوت ما اشتغل على هالجهاز (' + e.error + ')، اكتب طلبك تحت', 'Voice did not work on this device (' + e.error + '), type your order below'));
    };
    sr.onend = () => { if (session && !muted) { clearTimeout(restartT); restartT = setTimeout(() => runSR(SR), 250); } };
    try { sr.start(); } catch (e) { errCount++; if (errCount > 3) endSession(L('ما قدرت أشغّل المايك', 'Could not start the microphone')); else restartT = setTimeout(() => runSR(SR), 400); }
  }
  // Android repeats earlier words inside later results; only the new part of each phrase is used
  function addFinal(t) {
    const n = norm(t), last = finals.length ? norm(finals[finals.length - 1]) : '';
    if (last && (n === last || last.endsWith(n))) return;
    if (last && n.startsWith(last)) { const extra = t.split(/\s+/).slice(finals[finals.length - 1].split(/\s+/).length).join(' '); finals[finals.length - 1] = t; if (extra.trim()) handleText(extra); return; }
    finals.push(t); handleText(t);
  }
  function endSession(msg) {
    session = false; listening = false; clearTimeout(restartT); uiOn(false); hushNow();
    if (sr) { const s = sr; sr = null; try { s.onend = null; s.abort(); } catch (e) {} }
    if (vad) vad.stop();
    if (rt) rt.stop();
    setState(msg || '');
    sendDiag();
  }
  function stop() { endSession(''); }
  // what happened on this phone during the session (test site only), so problems can be traced without guessing
  function sendDiag() {
    let flag = false; try { flag = sessionStorage.getItem('dm-voice') === '1'; } catch (e) {}
    if ((window.DM_ENV === 'prod' && !flag) || !server) return;   // on the live site only for ?voice=1 test sessions
    const d = Object.assign({ ua: navigator.userAgent.slice(0, 160), talk, ac: vad && vad.ac ? vad.ac.state : null }, DG);
    fetch(VURL(), { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', apikey: APP_CONFIG.SUPABASE_KEY }, body: JSON.stringify({ slug: R.slug, diag: d }) }).catch(() => {});
    Object.assign(DG, { segs: 0, sent: 0, dropped: 0, maxRms: 0, ttsOk: 0, ttsFail: 0, local: 0, restarts: 0, errs: [] });
  }

  // server engine with silence detection
  let vad = null;
  async function startServer() {
    let ms;
    try { ms = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { endSession(L('اسمح للمتصفح يستخدم المايك (من إعدادات الموقع) وجرّب مرة ثانية', 'Allow microphone access for this site and try again')); return; }
    if (!session) { ms.getTracks().forEach(t => t.stop()); return; }
    const ac = actx && actx.state !== 'closed' ? actx : (actx = new (window.AudioContext || window.webkitAudioContext)());
    try { if (ac.state !== 'running') await ac.resume(); } catch (e) {}
    DG.acStart = ac.state;
    // the raw sound is taken straight from the mic and cut into phrases here (no MediaRecorder: on iPhone it
    // cannot be restarted quickly, so only the first phrase ever arrived). Each phrase is sent as a small WAV.
    const src = ac.createMediaStreamSource(ms), proc = ac.createScriptProcessor(4096, 1, 1), rate = ac.sampleRate;
    src.connect(proc); proc.connect(ac.destination);
    const PRE = Math.ceil(0.35 * rate / 4096);
    let seg = [], pre = [], speaking = false, lastVoice = 0, segStart = 0, voiced = 0, floor = -1, paused = false, queue = Promise.resolve(), level = 0;
    const flush = send => {
      const parts = seg; seg = []; const v = voiced; voiced = 0; speaking = false;
      if (!send) return;
      DG.segs++;
      if (v < 300 || !parts.length) { DG.dropped++; return; }
      DG.sent++; const blob = wav(parts, rate); queue = queue.then(() => sendSegment(blob));
    };
    proc.onaudioprocess = e => {
      try {
        const out = e.outputBuffer.getChannelData(0); out.fill(0);
        if (!session || paused) return;
        const x = new Float32Array(e.inputBuffer.getChannelData(0));
        let sum = 0; for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
        const rms = Math.sqrt(sum / x.length) * 128, now = Date.now(), dur = x.length / rate * 1000;
        level = rms;
        if (rms > DG.maxRms) DG.maxRms = Math.round(rms);
        // background noise (car engine, AC, street) is measured all the time; only sound clearly above it counts as speech
        if (floor < 0) floor = rms;
        const thr = Math.max(4, floor * 1.8 + 3);
        if (rms < thr) floor = floor * 0.97 + rms * 0.03; else floor = floor * 0.999 + rms * 0.001;
        DG.floor = Math.round(floor * 10) / 10;
        if (rms > thr) { if (!speaking) { speaking = true; segStart = now; seg = pre.slice(); } lastVoice = now; voiced += dur; }
        if (speaking) {
          seg.push(x);
          if (now - lastVoice > 750) flush(true);
          else if (now - segStart > 12000) flush(true);
        } else { pre.push(x); if (pre.length > PRE) pre.shift(); }
      } catch (err) { if (DG.errs.length < 5) DG.errs.push('proc:' + String(err && err.message || err).slice(0, 50)); }
    };
    el('vLevel').hidden = false;
    let raf = 0; const paint = () => { el('vLevel').firstChild.style.width = (paused ? 0 : Math.min(100, level * 6)) + '%'; if (session) raf = requestAnimationFrame(paint); }; paint();
    setState(L('بسمعك… احكي طلبك براحتك، وكل صنف بينضاف لحاله', 'Listening… keep talking, each item is added as you go'));
    vad = {
      // the reply is played through the speaker: stop listening meanwhile so the mic does not hear it as an order
      pause() { if (paused) return; if (speaking && voiced >= 300) flush(true); else flush(false); paused = true; pre = []; },
      resume() {
        if (!paused || !session) return;
        const tr = ms.getAudioTracks()[0];
        if (!tr || tr.readyState === 'ended') { DG.restarts++; const v = vad; vad = null; v.kill(); startServer(); return; }
        if (ac.state !== 'running') ac.resume().catch(() => {});
        paused = false; pre = [];
      },
      ac,
      kill() { cancelAnimationFrame(raf); proc.onaudioprocess = null; try { src.disconnect(); proc.disconnect(); } catch (e) {} ms.getTracks().forEach(t => t.stop()); },
      stop() { if (speaking) flush(true); this.kill(); el('vLevel').hidden = true; vad = null; },
    };
  }

  // ---------- live conversation (OpenAI Realtime over WebRTC): it hears, understands and answers in one step ----------
  // The server gives a short-lived key for this restaurant (menu and rules are set there); the phone talks to OpenAI
  // directly. The AI changes the cart only through the tools below, and every tool call is checked against the menu here.
  // the short-lived key is fetched when the panel opens (it is valid for 2 minutes), so the mic tap only has to connect
  let rtPre = null;
  function rtKey(force) {
    if (!force && rtPre && Date.now() - rtPre.at < 90000) return rtPre.p;
    const p = fetch(VURL(), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: APP_CONFIG.SUPABASE_KEY }, body: JSON.stringify({ slug: R.slug, realtime: true, mode, lang: App.lang, details: details(), cart: cartLines() }) })
      .then(r => (r.ok ? r.json() : null)).catch(() => null);
    rtPre = { at: Date.now(), p };
    return p;
  }
  async function startRealtime() {
    const t0 = Date.now();
    let cfg = await rtKey();
    rtPre = null; // one key per conversation
    txWait = 0; heardTx = [];
    DG.rtKeyMs = Date.now() - t0;
    if (!cfg || !cfg.key || !session) { DG.errs.push('rt-key'); return false; }
    let ms;
    try { ms = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { endSession(L('اسمح للمتصفح يستخدم المايك (من إعدادات الموقع) وجرّب مرة ثانية', 'Allow microphone access for this site and try again')); return true; }
    if (!session) { ms.getTracks().forEach(t => t.stop()); return true; }
    const pc = new RTCPeerConnection();
    DG.ice = [];
    pc.oniceconnectionstatechange = () => { if (DG.ice.length < 12) DG.ice.push(pc.iceConnectionState + '@' + (Date.now() - t0)); };
    let opened; const openP = new Promise(res => { opened = res; });
    if (!player) { player = new Audio(); player.setAttribute('playsinline', ''); }
    player.autoplay = true;
    pc.ontrack = e => { player.srcObject = e.streams[0]; const p = player.play(); if (p && p.catch) p.catch(() => {}); };
    pc.addTrack(ms.getAudioTracks()[0], ms);
    const dc = pc.createDataChannel('oai-events');
    const map = cfg.menu || [], calls = [];
    let level = 0, raf = 0, an = null;
    try { const ac = actx; if (ac) { an = ac.createAnalyser(); an.fftSize = 512; ac.createMediaStreamSource(ms).connect(an); } } catch (e) {}
    const send = o => { try { if (dc.readyState === 'open') dc.send(JSON.stringify(o)); } catch (e) {} };
    rt = {
      stop() { cancelAnimationFrame(raf); try { dc.close(); } catch (e) {} try { pc.close(); } catch (e) {} ms.getTracks().forEach(t => t.stop()); try { player.srcObject = null; } catch (e) {} el('vLevel').hidden = true; rt = null; clearTimeout(rtIdle); },
    };
    const idle = () => { clearTimeout(rtIdle); rtIdle = setTimeout(() => { if (rt) endSession(L('وقّفت المايك لأنه ما في كلام. اكبس عليه لتكمل', 'Mic stopped after a quiet minute. Tap to continue')); }, 60000); };
    dc.onopen = () => {
      DG.rtOpen = Date.now() - t0; idle(); opened(true);
      setState(L('بسمعك… احكي طلبك', 'Listening… say your order'));
      // a short greeting straight away, so the customer knows it is listening
      send({ type: 'response.create', response: { instructions: L('رحّب بجملة قصيرة جداً باللهجة العمانية، مثل: هلا والله! ايش تبا تطلب؟', 'Greet in one very short sentence and ask what they would like.') } });
    };
    dc.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch (x) { return; }
      DG.rtEvents = (DG.rtEvents || 0) + 1;
      switch (m.type) {
        case 'input_audio_buffer.speech_started': idle(); setState(L('بسمعك…', 'Listening…')); break;
        case 'input_audio_buffer.speech_stopped': setState(L('لحظة…', 'One moment…')); txWait++; break;
        case 'conversation.item.input_audio_transcription.completed': txWait = Math.max(0, txWait - 1); if (m.transcript) { heardTx.push({ at: Date.now(), t: m.transcript.trim() }); if (heardTx.length > 6) heardTx.shift(); showText(m.transcript.trim(), ''); (DG.said = DG.said || []).length < 30 && DG.said.push(m.transcript.trim().slice(0, 120)); } break;
        case 'conversation.item.input_audio_transcription.failed': txWait = Math.max(0, txWait - 1); break;
        case 'response.output_audio_transcript.done': case 'response.audio_transcript.done': if (m.transcript) { showReply(m.transcript, false); (DG.replies = DG.replies || []).length < 30 && DG.replies.push(m.transcript.slice(0, 120)); } setState(L('بسمعك… كمّل', 'Listening… go on')); break;
        case 'response.function_call_arguments.done': calls.push(m); break;
        case 'response.done': {
          if (!calls.length) break;
          const done = calls.splice(0);
          runTools(done);
          break;
        }
        case 'error': if (DG.errs.length < 8) DG.errs.push('rt:' + String(m.error && (m.error.code || m.error.message) || '').slice(0, 60)); break;
      }
    };
    // tools run once the customer's words are written out (at most 1.2 s), so each item can be checked against what was really said
    async function runTools(done) {
      for (let i = 0; i < 12 && txWait > 0; i++) await new Promise(r => setTimeout(r, 100));
      {
          for (const c of done) {
            let args = {}; try { args = JSON.parse(c.arguments || '{}'); } catch (x) {}
            const out = tool(c.name, args, map);
            (DG.tools = DG.tools || []).length < 40 && DG.tools.push(c.name + ':' + JSON.stringify(args).slice(0, 80) + '=>' + JSON.stringify(out).slice(0, 60));
            send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: c.call_id, output: JSON.stringify(out) } });
          }
          send({ type: 'response.create' });
      }
    }
    try {
      const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
      const ans = await fetch(cfg.url || 'https://api.openai.com/v1/realtime/calls', { method: 'POST', body: offer.sdp, headers: { Authorization: 'Bearer ' + cfg.key, 'Content-Type': 'application/sdp' } });
      if (!ans.ok) throw new Error('sdp ' + ans.status);
      await pc.setRemoteDescription({ type: 'answer', sdp: await ans.text() });
      // never leave the customer waiting: if the live connection is not up in 6 s, use the phrase-by-phrase mode
      const ok = await Promise.race([openP, new Promise(r => setTimeout(() => r(false), 6000))]);
      if (!ok) throw new Error('timeout');
    } catch (err) { DG.errs.push('rt:' + String(err && err.message || err).slice(0, 50)); if (rt) rt.stop(); return false; }
    DG.mode = 'realtime';
    el('vLevel').hidden = false;
    const buf = new Uint8Array(512);
    const paint = () => { if (an) { an.getByteTimeDomainData(buf); let sum = 0; for (const v of buf) sum += (v - 128) * (v - 128); level = Math.sqrt(sum / buf.length); if (level > (DG.maxRms || 0)) DG.maxRms = Math.round(level); } el('vLevel').firstChild.style.width = Math.min(100, level * 6) + '%'; if (rt) raf = requestAnimationFrame(paint); };
    paint();
    return true;
  }
  let rtIdle = 0, txWait = 0, heardTx = [], addsTurn = { k: -1, s: new Set() };
  function cartLines() { return Object.values(cart || {}).map(l => ({ id: l.id, qty: l.qty })); }
  function cartSummary() { return Object.values(cart || {}).map(l => { const it = items.find(i => i.id === l.id); return it ? (l.qty > 1 ? l.qty + ' × ' : '') + App.L(it, 'name') : null; }).filter(Boolean); }
  // runs one tool call from the AI; the answer tells it what happened and what is still missing
  function tool(name, a, map) {
    const missingNow = () => missing(ORDER());   // everything still unknown, in the order to ask it
    if (name === 'add_item' || name === 'remove_item') {
      let m = map[Number(a.item) - 1], it = m && items.find(i => i.id === m.id);
      if (!it) return { ok: false, error: 'not on the menu' };
      const heardNow = heardTx.filter(h => Date.now() - h.at < 30000).map(h => h.t);
      if (name === 'add_item') {
        const best = pickItem(String(a.said || ''), it, heardNow, map.map(x => items.find(i => i.id === x.id)));
        if (!best) { (DG.rejected = DG.rejected || []).push(String(a.said || '').slice(0, 40) + '≠' + App.L(it, 'name')); return { ok: false, error: 'the customer did not clearly ask for this item; ask them to repeat (ما سمعتك زين، عيد؟)' }; }
        if (best !== it) { (DG.swapped = DG.swapped || []).push(App.L(it, 'name') + '→' + App.L(best, 'name')); it = best; m = map.find(x => x.id === best.id) || { groups: [] }; a = { ...a, options: {} }; }
      }
      if (name === 'remove_item') { turn = null; apply0([{ type: 'remove', id: it.id }]); return { ok: true, cart: cartSummary() }; }
      if (it.is_available === false) return { ok: false, error: 'sold out today' };
      const opts = {};
      const og = it.options || [];
      (m.groups || []).forEach((g, gi) => { const full = og.find(x => x.id === g.id) || { choices: [] }; const picked = [].concat((a.options || {})[String(gi + 1)] ?? []); const v = picked.map(c => g.choices[Number(c) - 1]).filter(cid => cid && choiceHeard((full.choices || []).find(x => x.id === cid) || {}, heardNow)); if (v.length) opts[g.id] = v; });
      // the quantity the customer said next to the item wins; a box size (6/12) is never the quantity
      const sized = og.some(g => (g.choices || []).some(c => c.pieces));
      let qty = Math.max(1, Math.min(20, parseInt(a.qty) || 1));
      qty = sizeFromHeard(it, og, opts, qty, heardNow);
      const hq = heardQty(it, heardNow, sized, items);
      if (hq) qty = hq; else if (sized && og.some(g => (g.choices || []).some(c => c.pieces === qty))) qty = 1;
      else if (qty > 1 && !qtySaid(it, heardNow)) qty = 1;   // a quantity above 1 needs a number said with the item
      // the customer's last words remove this item ("شيل الكابتشينو"): never add it back
      if (heardNow.length && dropsIt(it, heardNow[heardNow.length - 1])) return { ok: false, error: 'the customer just asked to remove this item; do not add it' };
      // already in the cart and not in what the customer just said: the AI is repeating itself, not a new order
      if (heardNow.length && Object.values(cart || {}).some(l => l.id === it.id) && !mentions(it, heardNow[heardNow.length - 1])) return { ok: true, note: 'already in the cart, nothing added', cart: cartSummary(), missing: missingNow() };
      const need = og.find(g => g.required && g.type !== 'multi' && g.type !== 'pieces' && !(opts[g.id] || []).length);
      if (need) return { ok: false, ask: { option: App.L(need, 'name'), choices: (need.choices || []).map(c => App.L(c, 'name')) } };
      // the AI sometimes sends the same add twice for one sentence: count it once
      const sig = it.id + '|' + qty + '|' + JSON.stringify(opts), turnKey = heardTx.length;
      if (addsTurn.k !== turnKey) addsTurn = { k: turnKey, s: new Set() };
      if (addsTurn.s.has(sig)) return { ok: true, added: App.L(it, 'name'), note: 'already added', cart: cartSummary(), missing: missingNow() };
      addsTurn.s.add(sig);
      const before = cartCount();
      apply0([{ type: 'add', id: it.id, qty, opts, note: String(a.note || '').slice(0, 120) }]);
      // boxes whose flavours are chosen piece by piece are not added by voice: the screen shows a button to pick them
      if (cartCount() === before) return { ok: false, error: og.some(g => g.type === 'pieces' && g.required) ? 'the customer picks the flavours of this box on the screen (button shown); tell them briefly' : 'could not add', cart: cartSummary() };
      return { ok: true, added: App.L(it, 'name'), cart: cartSummary(), missing: missingNow() };
    }
    if (name === 'set_customer') {
      a = { ...a, car_plate: a.car_plate || a.plate, car_color: a.car_color || a.color || a.colour, car_make: a.car_make || a.car || a.make, phone: a.phone || a.mobile };
      const bad = [];
      for (const f of ['name', 'phone', 'car_make', 'car_color', 'car_plate']) if (a[f]) { const hn = heardTx.filter(h => Date.now() - h.at < 30000).map(h => h.t); let v = cleanField(f, String(a[f])); if (f === 'phone' && !(validField(f, v) && detailHeard(f, v, hn))) v = phoneFromHeard(hn) || v; if (validField(f, v) && detailHeard(f, v, hn)) setInfo(f, v); else bad.push(f); }
      if (bad.length) { refresh(); paintSum(); sync(); return { ok: false, error: 'not saved: ' + bad.join(', ') + ' (not clearly heard, or a phone that is not 8 digits starting with 7 or 9) - never guess details; ask the customer to say it again slowly', missing: missingNow() }; }
      refresh(); paintSum(); sync();
      return { ok: true, missing: missingNow() };
    }
    if (name === 'finish_order') {
      if (!cartCount()) return { ok: false, error: 'cart is empty' };
      const need = missing(REQ()); if (need.length) return { ok: false, missing: need };
      setTimeout(() => { if (cartCount()) { close(); openSheet(); } }, 1800);
      return { ok: true };
    }
    return { ok: false, error: 'unknown tool' };
  }
  // the AI's words for the item must look like the item's name, and (when the customer's words are written out) appear in them
  const nrm = x => String(x || '').toLowerCase().replace(/[ً-ٰٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).map(w => w.replace(/^(وال|بال|ال|و)(?=.{3,})/, '')).filter(w => w.length >= 3);
  const GEN = new Set(['ايس', 'iced', 'ice', 'hot', 'حار', 'بارد', 'ساخن', 'كبير', 'صغير', 'large', 'small', 'cold', 'واحد', 'اثنين', 'ثلاثه']);
  function lv(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
  const near = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && lv(a, b) <= Math.max(1, Math.floor(Math.min(a.length, b.length) / 4))) || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
  // ---- checks on what the AI adds, against what the customer really said (same code in voice-eval) ----
  const VTEMP = { 'ايس': '~c', 'iced': '~c', 'ice': '~c', 'بارد': '~c', 'cold': '~c', 'ساخن': '~h', 'حار': '~h', 'hot': '~h' };
  const VIGN = new Set(['كبير', 'صغير', 'large', 'small', 'واحد', 'اثنين', 'ثلاثه']);
  const vtoks = x => nrm(x).map(w => VTEMP[w] || w).filter(w => !VIGN.has(w));
  const own = it => [vtoks(it.name_ar), vtoks(it.name_en)].filter(n => n.length);
  const vhit = (b, ws) => ws.some(w => b[0] === '~' ? w === b : near(w, b));
  const matched = (it, ws) => Math.max(0, ...own(it).map(n => n.filter(b => vhit(b, ws)).length));
  const cover = (it, ws) => Math.max(0, ...own(it).map(n => n.filter(b => vhit(b, ws)).length / n.length));
  const saysIt = (it, s) => own(it).some(n => n.some(b => b[0] !== '~' && s.some(a => near(a, b))));
  // the item the customer asked for: most words heard, then the most complete name; the AI's pick wins a tie
  function pickItem(said, it, heardTexts, all) {
    const s = vtoks(said).filter(w => w[0] !== '~');
    if (!s.length) return null;
    // a transcript in Latin letters ("Abilate") cannot check Arabic names: there the AI's words count as well
    const ev = heardTexts.length ? heardTexts.flatMap(h => /[\u0600-\u06FF]/.test(h) ? vtoks(h) : vtoks(h).concat(vtoks(said))) : vtoks(said);
    const sv = vtoks(said), opp = sv.includes('~h') ? '~c' : sv.includes('~c') ? '~h' : '';   // the AI said hot (or iced): never the opposite one
    const pool = all.filter(x => x && (x.is_available !== false || x === it) && saysIt(x, s) && matched(x, ev) > 0 && (x === it || cover(x, sv) >= cover(it, sv)) && !(opp && own(x).some(n => n.includes(opp))));
    if (!pool.length) return null;
    const top = Math.max(...pool.map(x => matched(x, ev)));
    const c1 = pool.filter(x => matched(x, ev) === top);
    const topc = Math.max(...c1.map(x => cover(x, ev)));
    const c2 = c1.filter(x => cover(x, ev) === topc);
    if (topc < 0.5) return null;
    // hot or iced not heard clearly: the AI's own words decide between the two
    const tmp = sv.find(w => w[0] === '~'), c3 = c2.length > 1 && tmp ? c2.filter(x => own(x).some(n => n.includes(tmp))) : c2;
    if (c3.length === 1) return c3[0];
    if (c2.includes(it)) return it;
    return c2.length === 1 ? c2[0] : null;
  }
  // quantity words next to the item's name in what the customer said ("اثنين لاتيه", "لاتيه عدد ثلاثة")
  const QW = { 'واحد': 1, 'وحده': 1, 'one': 1, 'اثنين': 2, 'اثنان': 2, 'ثنين': 2, 'ثنتين': 2, 'اثنتين': 2, 'كوبين': 2, 'كوبان': 2, 'كاسين': 2, 'بوكسين': 2, 'بوكسان': 2, 'اثنتان': 2, 'حبتين': 2, 'two': 2, 'ثلاث': 3, 'ثلاثه': 3, 'تلاته': 3, 'three': 3, 'اربع': 4, 'اربعه': 4, 'four': 4, 'خمس': 5, 'خمسه': 5, 'five': 5, 'ست': 6, 'سته': 6, 'six': 6, 'سبع': 7, 'سبعه': 7, 'seven': 7, 'ثمان': 8, 'ثمانيه': 8, 'eight': 8, 'تسع': 9, 'تسعه': 9, 'nine': 9, 'عشر': 10, 'عشره': 10, 'ten': 10 };
  const rTok = x => String(x || '').toLowerCase().replace(/[ً-ٰٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean).map(w => QW[w] ? w : w.replace(/^(وال|بال|ال|و)(?=.{2,})/, ''));
  const qOf = w => QW[w] || (/^\d{1,2}$/.test(w) ? Number(w) : 0);
  function heardQty(it, heardTexts, hasSize, all) {
    const names = own(it).flat().filter(b => b[0] !== '~');
    for (const h of heardTexts.slice().reverse()) {
      const t = rTok(h);
      const at = t.map((w, i) => names.some(b => near(w, b)) ? i : -1).filter(i => i >= 0);
      if (!at.length) continue;
      // Arabic orders say the number either before each item ("اثنين لاتيه وواحد كابتشينو") or after it ("لاتيه اثنين واسبريسو واحد");
      // a sentence that ends with a number uses the second way
      const after = qOf(t[t.length - 1]) > 0 && !/^(قطع|قطعه|حبه|حبات|pieces)$/.test(t[t.length - 1]);
      if (after) {
        let j = at[at.length - 1] + 1; if (t[j] === 'عدد') j++;
        return !hasSize && qOf(t[j] || '') && !/^(قطع|قطعه|حبه|حبات|pieces)$/.test(t[j + 1] || '') ? qOf(t[j]) : 0;
      }
      for (let i = at[0] - 1, k = 0; i >= 0 && k < 3; i--, k++) { if (['من', 'عدد'].includes(t[i])) continue; const n = qOf(t[i]); if (n) return n; if (!VTEMP[t[i]]) break; }
      return 0;
    }
    return 0;
  }
  // an option choice counts only if the customer said it (its name, or the box size number)
  const SIZEW = { 6: ['6', 'سته', 'ست', 'six'], 12: ['12', 'اثنعشر', 'اثناعشر', 'اثناشر', 'اثنعش', 'ثنعش', 'ثنعشر', 'اطنعش', 'twelve'] };
  function choiceHeard(c, heardTexts) {
    if (!heardTexts.length) return true;   // speech not written out yet: trust the AI
    const t = heardTexts.flatMap(h => rTok(h)), j = t.join(' ');
    if (c.pieces) return (SIZEW[c.pieces] || [String(c.pieces)]).some(w => t.includes(w)) || (c.pieces === 12 && /(اثنا|اثني|اثنين) عشر/.test(j));
    const n = [...vtoks(c.name_ar || ''), ...vtoks(c.name_en || '')].filter(b => b[0] !== '~');
    return n.some(b => t.some(w => near(w, b)));
  }
  // apply without the app's own spoken reply (the live AI answers by itself)
  function apply0(actions) { const keep = respond; respond = () => {}; try { apply(actions); } finally { respond = keep; } }
  const DROPW = /(^| )(شيل|اشيل|شيلي|الغي|الغ|امسح|بدون|نسيت|remove|cancel)( |$)/;
  const dropsIt = (it, h) => DROPW.test(rTok(h).join(' ')) && mentions(it, h);
  // a quantity above 1 must come from a number said with the item (Latin-letter transcripts cannot be checked, so they pass)
  const qtySaid = (it, heardTexts) => { const ar = heardTexts.filter(h => /[\u0600-\u06FF]/.test(h)); if (!ar.length || ar.length < heardTexts.length) return true; return ar.some(h => mentions(it, h) && rTok(h).some(w => qOf(w) > 1)); };
  const mentions = (it, h) => { const names = own(it).flat().filter(b => b[0] !== '~'); return rTok(h).some(w => names.some(b => near(w, b))); };
  // a box size the customer said ("ستة قطع", "اثنعشر") but the AI left out, or passed as the quantity
  function sizeFromHeard(it, og, opts, qty, heardTexts) {
    // only what was said with this item, or the last answer ("ستة"), so phone digits never become a box size
    const names = own(it).flat().filter(b => b[0] !== '~');
    heardTexts = heardTexts.filter((h, i) => i === heardTexts.length - 1 || rTok(h).some(w => names.some(b => near(w, b))));
    for (const g of og) {
      if (opts[g.id] && opts[g.id].length) continue;
      const ch = (g.choices || []).filter(c => c.pieces);
      if (!ch.length) continue;
      const said = heardTexts.length ? ch.filter(c => choiceHeard(c, heardTexts)) : [];
      const pick = said.length === 1 ? said[0] : ch.find(c => c.pieces === qty);
      if (pick) { opts[g.id] = [pick.id]; if (pick.pieces === qty) qty = 1; }
    }
    return qty;
  }
  // phone digits spoken one by one ("تسعة واحد اثنين ...") read straight from what the customer said, when the AI dropped one
  const PDIG = { 'صفر': 0, 'zero': 0, 'واحد': 1, 'one': 1, 'اثنين': 2, 'اثنان': 2, 'ثنين': 2, 'two': 2, 'ثلاثه': 3, 'ثلاث': 3, 'three': 3, 'اربعه': 4, 'اربع': 4, 'four': 4, 'خمسه': 5, 'خمس': 5, 'five': 5, 'سته': 6, 'ست': 6, 'six': 6, 'سبعه': 7, 'سبع': 7, 'seven': 7, 'ثمانيه': 8, 'ثمان': 8, 'eight': 8, 'تسعه': 9, 'تسع': 9, 'nine': 9 };
  function phoneFromHeard(heardTexts) {
    for (const h of heardTexts.slice().reverse()) {
      let d = '';
      for (const w of rTok(h)) { if (/^\d+$/.test(w)) d += w; else if (w in PDIG) d += PDIG[w]; else if (d.length >= 8) break; else if (!['و', 'دبل'].includes(w)) d = d.length >= 7 ? d : ''; }
      const m = d.match(/[79]\d{7}/);
      if (m && d.length <= 9) return m[0];
    }
    return '';
  }
  // a customer detail is saved only if the customer said it: name / car words heard, colour heard, phone and plate digits heard
  const VCOLORS = [['ابيض', 'بيضاء', 'بيضا', 'بيضه', 'بيض', 'white'], ['اسود', 'سوداء', 'سودا', 'سوده', 'black'], ['فضي', 'فضيه', 'silver'], ['رمادي', 'رماديه', 'gray', 'grey'], ['احمر', 'حمراء', 'حمرا', 'red'], ['ازرق', 'زرقاء', 'زرقا', 'blue'], ['كحلي', 'كحليه', 'navy'], ['اخضر', 'خضراء', 'خضرا', 'green'], ['بني', 'بنيه', 'brown'], ['ذهبي', 'ذهبيه', 'gold', 'golden'], ['بيج', 'beige'], ['عنابي', 'عنابيه', 'maroon'], ['برتقالي', 'orange'], ['اصفر', 'صفراء', 'yellow']];
  function digitsHeard(heardTexts) { return heardTexts.map(h => rTok(h).map(w => /^\d+$/.test(w) ? w : (w in PDIG ? String(PDIG[w]) : ' ')).join('').replace(/\s+/g, ' ')).join(' '); }
  function detailHeard(f, v, heardTexts) {
    if (!heardTexts.length) return true;   // speech not written out yet: trust the AI
    const t = heardTexts.flatMap(h => rTok(h));
    if (!heardTexts.some(h => /[\u0600-\u06FF]/.test(h)) && (f === 'name' || f === 'car_make' || f === 'car_color')) return true;   // Latin-letter transcript cannot check Arabic words
    if (f === 'phone' || f === 'car_plate') { const d = String(v).replace(/\D/g, ''); return !!d && digitsHeard(heardTexts).replace(/\s/g, '').includes(d); }
    if (f === 'car_color') { const cv = rTok(v)[0] || '', g = VCOLORS.find(c => c.some(x => x === cv || near(x, cv))); return g ? g.some(x => t.some(w => w === x || near(w, x))) : t.some(w => near(w, cv)); }
    if ((f === 'name' || f === 'car_make') && !/[\u0600-\u06FF]/.test(v)) return true;   // written in English letters: cannot be checked against Arabic speech
    return rTok(v).filter(w => w.length >= 3).some(a => t.some(w => near(w, a) || (a.length >= 3 && w === a)));
  }
  function validField(f, v) { return f === 'phone' ? /^[79]\d{7}$/.test(v) : f === 'car_plate' ? /^\d{1,5}( [A-Zء-ي ]{1,3})?$/.test(v) : !!v; }
  function cleanField(f, v) {
    v = v.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
    if (f === 'phone') { let d = v.replace(/\D/g, ''); if (d.startsWith('00968')) d = d.slice(5); else if (d.startsWith('968') && d.length === 11) d = d.slice(3); return d.slice(0, 15); }
    if (f === 'car_plate') { const m = v.match(/(\d{1,5})\s*([A-Za-zء-ي](?:\s?[A-Za-zء-ي])?)?/); return m ? m[1] + (m[2] ? ' ' + m[2].toUpperCase() : '') : v.slice(0, 20); }
    return v.slice(0, 40);
  }
  // float samples -> 16 kHz 16-bit mono WAV
  function wav(parts, rate) {
    const n = parts.reduce((a, p) => a + p.length, 0), ratio = rate / 16000, m = Math.floor(n / ratio);
    const all = new Float32Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    const b = new ArrayBuffer(44 + m * 2), v = new DataView(b), w = (off, str) => { for (let i = 0; i < str.length; i++) v.setUint8(off + i, str.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + m * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, m * 2, true);
    for (let i = 0; i < m; i++) {
      const a = Math.floor(i * ratio), z = Math.min(n, Math.floor((i + 1) * ratio)); let sum = 0; for (let j = a; j < z; j++) sum += all[j];
      const val = Math.max(-1, Math.min(1, sum / Math.max(1, z - a))); v.setInt16(44 + i * 2, val < 0 ? val * 0x8000 : val * 0x7fff, true);
    }
    return new Blob([b], { type: 'audio/wav' });
  }
  async function sendSegment(blob, text) {
    try {
      const b64 = blob ? await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); }) : null;
      if (text) setState(L('لحظة… عم أفهم طلبك', 'One moment… understanding your order'));
      const r = await fetch(VURL(), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: APP_CONFIG.SUPABASE_KEY }, body: JSON.stringify({ slug: R.slug, audio: b64, text: text || undefined, mime: blob ? blob.type : undefined, previous: finals.slice(-3).join(' '), details: details(), asked: asked || undefined, lang: App.lang, pending: pending ? { item_id: pending.item.id, group_id: pending.groupId } : null, cart: cartLines().map(l => ({ id: l.item.id, qty: l.qty })) }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'failed');
      if (j.transcript && !text) { finals.push(j.transcript); showText(finals.join(' '), ''); }
      if (text) setState('');
      const acts = (j.actions || []).slice();
      const said = j.transcript || text || '';
      if (said) { const prev = finals.slice(-2, -1).join(' '); const loc = parse((prev ? prev + ' ' : '') + said, [], null).actions.filter(a => a.type === 'info'); for (const a of loc) if (!acts.some(b => b.type === 'info' && b.field === a.field) && !(draft && draft[a.field])) acts.push(a); }
      if (j.transcript && !acts.some(a => a.type === 'checkout') && parse(j.transcript, [], null).actions.some(a => a.type === 'checkout')) acts.push({ type: 'checkout' });
      if (acts.length) apply(acts); else if (said && answerAsked(said)) {} else if (said && askedMore && /^(لا|لاء|no|nope|بس|لا بس)( شكرا| thanks)?$/.test(norm(said).trim())) apply([{ type: 'checkout' }]);
    } catch (e) { DG.errs.push(String(e && e.message || e).slice(0, 60)); if (text) handleText(text); else setState(L('صار خطأ بالاتصال، كمّل حكي أو اكتب طلبك', 'Connection problem, keep talking or type your order')); }
  }

  // ---------- applying what was understood ----------
  function handleText(text) {
    const r = parse(text, items, pending);
    if (!r.actions.length && answerAsked(text)) return;
    if (!r.actions.length && askedMore && /^(لا|لاء|no|nope|بس|لا بس)( شكرا| thanks)?$/.test(norm(text).trim())) { apply([{ type: 'checkout' }]); return; }
    if (!r.actions.length) { addLog('warn', L('ما فهمت أي صنف', 'No item recognised'), L('جرّب تقول اسم الصنف متل ما هو بالمنيو', 'Try saying the item name as it is on the menu')); return; }
    apply(r.actions);
  }
  function apply(actions) {
    turn = { added: [], info: [], unknown: [], checkout: false };
    for (const a of actions) {
      if (a.type === 'clear') { cart = {}; saveCart(); addLog('info', L('فضّيت السلة', 'Cart cleared')); continue; }
      if (a.type === 'answer' && pending) { const p = pending; pending = null; el('vAsk').innerHTML = ''; setState(''); p.opts[p.groupId] = [a.choice]; addItem(p.item, p.qty, p.opts, p.note); continue; }
      if (a.type === 'info') { setInfo(a.field, a.value); continue; }
      if (a.type === 'unknown') { turn.unknown.push(a.said); addLog('warn', '«' + a.said + '»', L('مش موجود بالمنيو', 'is not on the menu')); continue; }
      if (a.type === 'checkout') { turn.checkout = true; continue; }
      const it = items.find(i => i.id === (a.id || a.item_id)); if (!it) continue;
      if (a.type === 'remove') { let n = 0; for (const k in cart) if (cart[k].id === it.id) { n += cart[k].qty; delete cart[k]; } saveCart(); addLog('info', L('شلت ', 'Removed ') + App.L(it, 'name'), n ? '' : L('ما كان بالسلة', 'was not in the cart')); continue; }
      if (a.type === 'add') addItem(it, a.qty || 1, cleanOpts(it, a.opts || a.options || {}), a.note || '');
    }
    refresh(); paintSum(); sync();
    respond(turn);
  }
  function cleanOpts(it, o) { const out = {}; for (const g of it.options || []) { const v = (o[g.id] || []).filter(cid => (g.choices || []).some(c => c.id === cid)); if (v.length) out[g.id] = g.type === 'single' || !g.type ? [v[0]] : v; } return out; }
  function addItem(it, qty, opts, note) {
    if (it.is_available === false) { addLog('warn', App.L(it, 'name'), L('خلص اليوم', 'is sold out today')); return; }
    const pieces = (it.options || []).find(g => g.type === 'pieces' && g.required);
    if (pieces) { askPick(it); return; }
    const need = (it.options || []).find(g => g.required && g.type !== 'multi' && !(opts[g.id] || []).length);
    if (need) { askChoice(it, qty, opts, note, need); return; }
    addLine(it.id, opts, qty, note);
    const key = lineKey(it.id, opts, (note || '').trim().slice(0, 140));
    const optTxt = (it.options || []).flatMap(g => (opts[g.id] || []).map(cid => { const c = (g.choices || []).find(x => x.id === cid); return c ? App.L(c, 'name') : ''; })).filter(Boolean);
    addLog('ok', `${App.L(it, 'name')}${qty > 1 ? ' ×' + qty : ''}`, [optTxt.join('، '), note].filter(Boolean).join(' · '), { key, qty });
    fly(App.L(it, 'name'));
    if (turn) turn.added.push((qty > 1 ? (App.lang === 'ar' ? (['', '', 'اثنين', 'ثلاثة', 'أربعة', 'خمسة', 'ستة'][qty] || qty) : qty) + ' ' : '') + App.L(it, 'name'));
  }
  function askChoice(it, qty, opts, note, g) {
    pending = { item: it, qty, opts, note, groupId: g.id };
    el('vAsk').innerHTML = `<div class="vask"><b>${esc(App.L(it, 'name'))}: ${esc(App.L(g, 'name') || L('اختار', 'Choose'))}؟</b><div class="ch">${(g.choices || []).map(c => `<button data-ch="${esc(c.id)}">${esc(App.L(c, 'name'))}${Number(c.price) ? ' +' + Number(c.price).toFixed(3) : ''}</button>`).join('')}</div></div>`;
    el('vAsk').querySelectorAll('[data-ch]').forEach(b => b.onclick = () => { el('vAsk').innerHTML = ''; apply([{ type: 'answer', choice: b.dataset.ch }]); });
    setState(L('قلّي أو اختار من تحت', 'Say it or pick below'));
  }
  function askFromServer(ask) { const it = items.find(i => i.id === ask.item_id), g = it && (it.options || []).find(x => x.id === ask.group_id); if (it && g) askChoice(it, ask.qty || 1, cleanOpts(it, ask.opts || {}), ask.note || '', g); }
  function askPick(it) {
    el('vAsk').innerHTML = `<div class="vask"><b>${esc(App.L(it, 'name'))}: ${L('اختار النكهات من هون', 'pick the flavours here')}</b><div class="ch"><button id="vPick">${L('اختار القطع', 'Choose pieces')}</button></div></div>`;
    el('vPick').onclick = () => { el('vAsk').innerHTML = ''; close(); openPicker(it.id); };
  }
  const DET = () => [['name', L('الاسم', 'Name')], ['phone', L('الجوال', 'Mobile')], ...(mode === 'car' ? [['car_make', L('السيارة', 'Car')], ['car_color', L('اللون', 'Colour')], ['car_plate', L('رقم اللوحة', 'Plate')]] : [])];
  function details() { const d = Object.assign({}, typeof getCar === 'function' ? getCar() : {}, draft || {}); const o = {}; for (const [k] of DET()) if (d[k]) o[k] = d[k]; return o; }
  function paintDet() {
    if (!ready) return; const d = details();
    el('vDet').innerHTML = DET().map(([k, lb]) => `<span class="${d[k] ? 'ok' : ''}">${d[k] ? '✓' : '○'} ${lb}${d[k] ? ': <b>' + esc(d[k]) + '</b>' : ''}</span>`).join('');
  }
  function setInfo(field, value) {
    draft = Object.assign({}, typeof getCar === 'function' ? getCar() : {}, draft, { [field]: value });
    // the checkout form may already be on the page (sheet opened before); put the value there too so it is not read back empty
    const inp = document.querySelector(`#carForm [name="${field}"]`); if (inp) inp.value = value;
    const label = { name: L('الاسم', 'Name'), phone: L('الجوال', 'Mobile'), car_plate: L('رقم السيارة', 'Plate'), car_make: L('السيارة', 'Car'), car_color: L('اللون', 'Colour') }[field] || field;
    addLog('info', `${label}: ${value}`, L('انحفظ لصفحة الطلب', 'saved for checkout'));
    if (turn) turn.info.push(field);
    if (asked === field) asked = null;
    paintDet();
  }
  function addLog(kind, title, sub, undo) { log.unshift({ kind, title, sub, undo }); renderLog(); }
  function renderLog() {
    el('vLog').innerHTML = log.slice(0, 12).map((l, i) => `<div class="vli ${l.kind === 'ok' ? '' : l.kind}"><span class="ck">${l.kind === 'ok' ? '✓' : l.kind === 'warn' ? '!' : 'i'}</span><span class="tx"><b>${esc(l.title)}</b>${l.sub ? `<small>${esc(l.sub)}</small>` : ''}</span>${l.undo ? `<button class="un" data-un="${i}">${L('تراجع', 'Undo')}</button>` : ''}</div>`).join('');
    el('vLog').querySelectorAll('[data-un]').forEach(b => b.onclick = () => {
      const l = log[+b.dataset.un]; if (!l || !l.undo) return;
      const c = cart[l.undo.key]; if (c) { c.qty -= l.undo.qty; if (c.qty <= 0) delete cart[l.undo.key]; saveCart(); }
      l.undo = null; l.kind = 'info'; l.title = L('تراجعت عن: ', 'Undone: ') + l.title;
      renderLog(); refresh(); paintSum(); sync();
    });
  }
  function fly(name) {
    const from = el('vMic').getBoundingClientRect(), to = (el('vSum') || el('vMic')).getBoundingClientRect();
    const f = document.createElement('div'); f.className = 'vfly'; f.textContent = '+ ' + name; document.body.appendChild(f);
    f.style.left = (from.left + from.width / 2 - 40) + 'px'; f.style.top = (from.top + 10) + 'px';
    requestAnimationFrame(() => { f.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(.6)`; f.style.opacity = '0'; });
    setTimeout(() => f.remove(), 700);
    const cb = document.getElementById('cartbar'); if (cb) { cb.classList.remove('bump'); void cb.offsetWidth; cb.classList.add('bump'); }
  }

  // ---------- talking back: confirm what was added and ask for what is still missing ----------
  let askedMore = false, turn = null, asked = null, askCount = {}, muted = false, sayTok = 0, player = null, lastSaid = '', lastSaidAt = 0;
  const ttsCache = new Map();
  const REQ = () => (mode === 'car' ? ['phone', 'car_plate'] : mode === 'table' ? [] : ['phone']);
  const ORDER = () => (mode === 'car' ? ['name', 'phone', 'car_make', 'car_color', 'car_plate'] : mode === 'table' ? [] : ['name', 'phone']);
  const Q = k => ({
    name: L('ايش اسمك؟', 'Your name?'),
    phone: L('كم رقم تلفونك؟', 'Your mobile number?'),
    car_make: L('ايش سيارتك ولونها؟', 'What car, and what colour?'),
    car_color: L('ولونها ايش؟', 'And the colour?'),
    car_plate: L('كم رقم اللوحة؟', 'Plate number?'),
  })[k];
  function missing(list) { const d = details(); return list.filter(k => !d[k]); }
  function joinNames(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join('، ') + L(' و', ' and ') + a[a.length - 1]; }
  const P = {
    hi: () => L('هلا والله! ايش تبا تطلب؟', 'Hi! What can I get you?'),
    ok: () => L('تمام.', 'Got it.'),
    notOnMenu: () => L('هذا ما موجود عندنا.', 'We do not have that.'),
    what: () => L('ايش تبا تطلب؟', 'What can I get you?'),
    review: () => L('تمام، راجع طلبك وأرسله.', 'Done, review your order and send it.'),
    more: () => L('تبا شي ثاني؟', 'Anything else?'),
  };
  // every phrase the app can say, fetched once when the mic opens so replies play straight away
  function phrases() { return [...new Set([...ORDER().map(Q), P.more(), P.review(), P.what(), P.notOnMenu(), P.notOnMenu() + ' ' + P.what()])]; }
  // fetched two at a time as soon as the panel opens, so they are ready before the customer finishes the first sentence
  let prefetched = false;
  function prefetch() {
    if (!server || !talk || prefetched) return; prefetched = true;
    const list = phrases(); let i = 0;
    const next = () => { if (i >= list.length) return; const t = list[i++]; tts(t).catch(() => {}).then(next); };
    next(); next();
  }
  function greet() { if (!log.length && !cartCount()) say(P.hi()); }
  function respond(t) {
    if (!t) return; turn = null; askedMore = false;
    const parts = [], talkp = [];
    if (t.added.length) parts.push(L('تمام، ضفت ', 'Done, added ') + joinNames(t.added) + '.');
    else if (t.info.length) parts.push(L('تمام.', 'Got it.'));
    if (t.unknown.length) { parts.push(L(`«${t.unknown[0]}» مش موجود بالمنيو.`, `"${t.unknown[0]}" is not on the menu.`)); talkp.length = 0; talkp.push(P.notOnMenu()); }
    const out = (extra, after) => { if (extra) { parts.push(extra); talkp.push(extra); } say(parts.join(' '), after, talkp.join(' ')); };
    if (pending) { const g = (pending.item.options || []).find(x => x.id === pending.groupId); return out(`${App.L(pending.item, 'name')}: ${g ? App.L(g, 'name') : L('اختار', 'choose')}؟`); }
    if (!cartCount()) { if (parts.length) out(P.what()); return; }
    const need = missing(REQ());
    if (t.checkout && !need.length) { asked = null; out(P.review(), () => { if (!pending && cartCount()) { close(); openSheet(); } }); return; }
    // ask each missing detail at most twice, required ones first when the customer wants to finish
    const order = t.checkout ? [...need, ...missing(ORDER()).filter(k => !need.includes(k))] : missing(ORDER());
    const k = order.find(x => (askCount[x] || 0) < 2) || (t.checkout ? need[0] : null);
    if (k) { asked = k; askCount[k] = (askCount[k] || 0) + 1; out(Q(k)); }
    else { asked = null; askedMore = true; out(P.more()); }
  }
  // a short reply to a question the app asked ("أحمد", "91234567", "بيضاء") is taken as that detail
  function answerAsked(text) {
    if (!asked) return false;
    let v = String(text || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[.،,!؟?]/g, ' ').trim();
    if (!v || v.split(/\s+/).length > 6) return false;
    if (/^(اه|آه|ايوه|ايوا|نعم|لا|تمام|اوكي|خلاص|طيب|yes|no|ok|okay)$/i.test(v)) return false;
    if (asked === 'phone') { let d = v.replace(/\D/g, ''); if (d.startsWith('00968')) d = d.slice(5); else if (d.startsWith('968') && d.length === 11) d = d.slice(3); if (d.length < 7) return false; v = d; }
    else if (asked === 'car_plate') { const m = v.match(/(\d{1,5})\s*([A-Za-zء-ي](?:\s?[A-Za-zء-ي])?)?/); if (!m) return false; v = m[1] + (m[2] ? ' ' + m[2].toUpperCase() : ''); }
    else v = v.replace(/^(اسمي|انا|أنا|لونها|لونه|سيارتي|نوعها|my name is|it'?s|its)\s+/i, '').trim();
    if (!v) return false;
    turn = { added: [], info: [], unknown: [], checkout: false };
    setInfo(asked, v); respond(turn); return true;
  }
  function paintSpk() { if (!ready) return; const b = el('vSpk'); b.classList.toggle('on', talk); b.innerHTML = (talk ? SPK : SPK0) + `<span>${talk ? L('الرد بصوت', 'Voice replies') : L('بدون صوت', 'Muted')}</span>`; }
  function showReply(t, on) { el('vReply').hidden = !t; el('vReplyT').textContent = t || ''; el('vReply').classList.toggle('talking', !!on); }
  // phones only play sound started by a tap: prime one audio element (and speech synthesis) on the mic tap and reuse it
  function unlockAudio() {
    try {
      if (!player) { player = new Audio(); player.setAttribute('playsinline', ''); }
      const sr = 8000, n = 400, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, str) => [...str].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
      player.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); player.play().catch(() => {});
    } catch (e) {}
    try { if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(' ')); } catch (e) {}
  }
  function mute(on) {
    muted = on;
    if (vad) on ? vad.pause() : setTimeout(() => { if (!muted && vad) vad.resume(); }, 500);
    else if (SRC && session) { if (on) { if (sr) { const s = sr; sr = null; try { s.onend = null; s.abort(); } catch (e) {} } } else setTimeout(() => { if (!muted && session && !sr) runSR(SRC); }, 250); }
    if (session) setState(on ? L('لحظة…', 'One moment…') : L('بسمعك… كمّل', 'Listening… go on'));
  }
  let curSrc = null;
  function hushNow() { sayTok++; try { if (curSrc) { curSrc.onended = null; curSrc.stop(); curSrc = null; } } catch (e) {} try { if (player) player.pause(); } catch (e) {} try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {} if (muted) mute(false); if (ready) el('vReply').classList.remove('talking'); }
  // spoken audio per phrase: memory, then the phone's cache (kept between visits), then the server
  function tts(text) {
    if (ttsCache.has(text)) return ttsCache.get(text);
    const key = 'https://voice.local/' + (App.lang === 'ar' ? 'ar/' : 'en/') + encodeURIComponent(text);
    const p = (async () => {
      let c = null; try { c = window.caches ? await caches.open('dm-voice-2') : null; } catch (e) {}
      let res = c ? await c.match(key).catch(() => null) : null;
      if (!res) {
        const r = await fetch(VURL(), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: APP_CONFIG.SUPABASE_KEY }, body: JSON.stringify({ slug: R.slug, say: text, lang: App.lang }) });
        if (!r.ok || !(r.headers.get('content-type') || '').includes('audio')) throw new Error('tts');
        const b = await r.blob(); res = new Response(b, { headers: { 'Content-Type': 'audio/mpeg' } });
        if (c) c.put(key, res.clone()).catch(() => {});
      }
      return URL.createObjectURL(await res.blob());
    })();
    p.catch(() => ttsCache.delete(text));
    ttsCache.set(text, p); return p;
  }
  function say(shown, after, spoken) {
    if (!shown) return;
    showReply(shown, false);
    const text = spoken || shown;
    const tok = ++sayTok;
    const finish = () => { if (tok !== sayTok) return; el('vReply').classList.remove('talking'); if (muted) mute(false); if (after) after(); };
    if (!talk || !session || (text === lastSaid && Date.now() - lastSaidAt < 4000)) { if (after) setTimeout(after, 700); return; }
    lastSaid = text; lastSaidAt = Date.now();
    try { if (curSrc) { curSrc.onended = null; curSrc.stop(); curSrc = null; } } catch (e) {} try { if (player) player.pause(); } catch (e) {} try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
    let started = false;
    const begin = () => { if (started || tok !== sayTok) return false; started = true; mute(true); el('vReply').classList.add('talking'); return true; };
    const late = setTimeout(() => { if (!started && tok === sayTok) { sayTok++; if (after) after(); } }, 1200);
    const guard = setTimeout(finish, 12000);
    const done = () => { clearTimeout(guard); clearTimeout(late); finish(); };
    const local = () => {
      DG.local++;
      try {
        if (!window.speechSynthesis) return done();
        const u = new SpeechSynthesisUtterance(text); u.lang = App.lang === 'ar' ? 'ar-SA' : 'en-US'; u.rate = 1.05;
        const vs = speechSynthesis.getVoices(), vo = vs.find(x => x.lang && x.lang.toLowerCase().startsWith(App.lang === 'ar' ? 'ar' : 'en'));
        if (App.lang === 'ar' && vs.length && !vo) return done(); if (vo) u.voice = vo;
        if (!begin()) return;
        u.onend = done; u.onerror = done; speechSynthesis.speak(u);
      } catch (e) { done(); }
    };
    if (!server) return local();
    tts(text).catch(() => { DG.ttsFail++; return null; })
      .then(async u => {
        if (tok !== sayTok) return;
        if (!u) return local();
        DG.ttsOk++;
        const ac = (vad && vad.ac) || (actx && actx.state !== 'closed' ? actx : null);
        if (ac) {
          try {
            if (ac.state !== 'running') await ac.resume();
            const buf = await ac.decodeAudioData(await (await fetch(u)).arrayBuffer());
            if (tok !== sayTok) return;
            if (!begin()) return;
            const src = ac.createBufferSource(); src.buffer = buf; src.connect(ac.destination);
            src.onended = done; src.start(); curSrc = src; return;
          } catch (e) { DG.errs.push('ac:' + String(e && e.message || e).slice(0, 40)); }
        }
        if (!begin()) return;
        if (!player) player = new Audio();
        player.onended = done; player.onerror = () => local();
        try { player.defaultPlaybackRate = 1.15; player.preservesPitch = true; } catch (e) {} player.src = u; try { player.playbackRate = 1.15; } catch (e) {} const pr = player.play(); if (pr && pr.catch) pr.catch(() => local());
      }).catch(() => local());
  }

  window.Voice = { init, sync, handleText, apply, _tool: (n, a, m) => tool(n, a, m), _state: () => ({ pending, log, server, asked, askCount, muted, reply: el('vReplyT') && el('vReplyT').textContent }) };
})();
