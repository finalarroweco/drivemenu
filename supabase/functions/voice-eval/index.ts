// Voice-ordering test runner (test database only).
// POST { token, from, to, voice?, noise?, run?, legacy? } -> runs cases n in [from, to) through the same live assistant customers talk to:
//   1. the customer's words become speech (gpt-4o-mini-tts, Gulf voice) with optional car noise,
//   2. a live session is opened with the key voice-order makes for camel-test (same menu, rules and tools),
//   3. tool calls are answered exactly as the menu page does (same checks), and the final cart/details are scored.
// Results go to voice_evals. Needs OPENAI_API_KEY. Not for production.
import { createClient } from "npm:@supabase/supabase-js@2";
// the test cases live in the voice_eval_cases table (n, id, grp, c = {id,g,t,i?,d?,f?,x?}); cases.ts is the source they were loaded from
type Case = { id: string; g: string; t: string[]; i?: [string, number, string?][]; d?: Record<string, string>; f?: boolean; x?: boolean };

const KEY = Deno.env.get("OPENAI_API_KEY") || "";
const URL0 = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL0, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const VOICES = ["ash", "coral", "echo", "sage", "onyx", "nova"];

// ---------- text helpers (same rules as the menu page) ----------
const nrm = (x: string) => String(x || "").toLowerCase().replace(/[ً-ٰٟـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).map((w) => w.replace(/^(وال|بال|ال|و)(?=.{3,})/, "")).filter((w) => w.length >= 3);
const GEN = new Set(["ايس", "iced", "ice", "hot", "حار", "بارد", "ساخن", "كبير", "صغير", "large", "small", "cold", "واحد", "اثنين", "ثلاثه"]);
function lv(a: string, b: string) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
const near = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && lv(a, b) <= Math.max(1, Math.floor(Math.min(a.length, b.length) / 4))) || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
// the check live before this change (kept to measure the baseline with body.legacy)
function saidOk(said: string, it: any, heard: string[]) {
  const s = nrm(said).filter((w) => !GEN.has(w));
  const names = [...nrm(it.name_ar), ...nrm(it.name_en)].filter((w) => !GEN.has(w));
  if (!s.length || !s.some((a) => names.some((b) => near(a, b)))) return false;
  if (!heard.length) return true;
  const words = heard.flatMap((h) => nrm(h));
  return names.some((b) => words.some((w) => near(w, b))) || s.some((a) => words.some((w) => near(w, a)));
}
// same checks as the menu page (copied from voice.js)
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
const QW = { 'واحد': 1, 'وحده': 1, 'واحده': 1, 'one': 1, 'اثنين': 2, 'اثنان': 2, 'ثنين': 2, 'ثنتين': 2, 'اثنتين': 2, 'كوبين': 2, 'كوبان': 2, 'كاسين': 2, 'بوكسين': 2, 'بوكسان': 2, 'اثنتان': 2, 'حبتين': 2, 'two': 2, 'ثلاث': 3, 'ثلاثه': 3, 'تلاته': 3, 'three': 3, 'اربع': 4, 'اربعه': 4, 'four': 4, 'خمس': 5, 'خمسه': 5, 'five': 5, 'ست': 6, 'سته': 6, 'six': 6, 'سبع': 7, 'سبعه': 7, 'seven': 7, 'ثمان': 8, 'ثمانيه': 8, 'eight': 8, 'تسع': 9, 'تسعه': 9, 'nine': 9, 'عشر': 10, 'عشره': 10, 'ten': 10 };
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
const DIG = { 'صفر': 0, 'zero': 0, 'واحد': 1, 'one': 1, 'اثنين': 2, 'اثنان': 2, 'ثنين': 2, 'two': 2, 'ثلاثه': 3, 'ثلاث': 3, 'three': 3, 'اربعه': 4, 'اربع': 4, 'four': 4, 'خمسه': 5, 'خمس': 5, 'five': 5, 'سته': 6, 'ست': 6, 'six': 6, 'سبعه': 7, 'سبع': 7, 'seven': 7, 'ثمانيه': 8, 'ثمان': 8, 'eight': 8, 'تسعه': 9, 'تسع': 9, 'nine': 9 };
function phoneFromHeard(heardTexts) {
  for (const h of heardTexts.slice().reverse()) {
    let d = '';
    for (const w of rTok(h)) { if (/^\d+$/.test(w)) d += w; else if (w in DIG) d += DIG[w]; else if (d.length >= 8) break; else if (!['و', 'دبل'].includes(w)) d = d.length >= 7 ? d : ''; }
    const m = d.match(/[79]\d{7}/);
    if (m && d.length <= 9) return m[0];
  }
  return '';
}
// a customer detail is saved only if the customer said it: name / car words heard, colour heard, phone and plate digits heard
const COLORS = [['ابيض', 'بيضاء', 'بيضا', 'بيضه', 'بيض', 'white'], ['اسود', 'سوداء', 'سودا', 'سوده', 'black'], ['فضي', 'فضيه', 'silver'], ['رمادي', 'رماديه', 'gray', 'grey'], ['احمر', 'حمراء', 'حمرا', 'red'], ['ازرق', 'زرقاء', 'زرقا', 'blue'], ['كحلي', 'كحليه', 'navy'], ['اخضر', 'خضراء', 'خضرا', 'green'], ['بني', 'بنيه', 'brown'], ['ذهبي', 'ذهبيه', 'gold', 'golden'], ['بيج', 'beige'], ['عنابي', 'عنابيه', 'maroon'], ['برتقالي', 'orange'], ['اصفر', 'صفراء', 'yellow']];
function digitsHeard(heardTexts) { return heardTexts.map(h => rTok(h).map(w => /^\d+$/.test(w) ? w : (w in DIG ? String(DIG[w]) : ' ')).join('').replace(/\s+/g, ' ')).join(' '); }
function detailHeard(f, v, heardTexts) {
  if (!heardTexts.length) return true;   // speech not written out yet: trust the AI
  const t = heardTexts.flatMap(h => rTok(h));
  if (!heardTexts.some(h => /[\u0600-\u06FF]/.test(h)) && (f === 'name' || f === 'car_make' || f === 'car_color')) return true;   // Latin-letter transcript cannot check Arabic words
  if (f === 'phone' || f === 'car_plate') { const d = String(v).replace(/\D/g, ''); return !!d && digitsHeard(heardTexts).replace(/\s/g, '').includes(d); }
  if (f === 'car_color') { const cv = rTok(v)[0] || '', g = COLORS.find(c => c.some(x => x === cv || near(x, cv))); return g ? g.some(x => t.some(w => w === x || near(w, x))) : t.some(w => near(w, cv)); }
  if ((f === 'name' || f === 'car_make') && !/[\u0600-\u06FF]/.test(v)) return true;   // written in English letters: cannot be checked against Arabic speech
  return rTok(v).filter(w => w.length >= 3).some(a => t.some(w => near(w, a) || (a.length >= 3 && w === a)));
}
function validField(f: string, v: string) { return f === "phone" ? /^[79]\d{7}$/.test(v) : f === "car_plate" ? /^\d{1,5}( [A-Zء-ي ]{1,3})?$/.test(v) : !!v; }
function cleanField(f: string, v: string) {
  v = v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();
  if (f === "phone") { let d = v.replace(/\D/g, ""); if (d.startsWith("00968")) d = d.slice(5); else if (d.startsWith("968") && d.length === 11) d = d.slice(3); return d.slice(0, 15); }
  if (f === "car_plate") { const m = v.match(/(\d{1,5})\s*([A-Za-zء-ي](?:\s?[A-Za-zء-ي])?)?/); return m ? m[1] + (m[2] ? " " + m[2].toUpperCase() : "") : v.slice(0, 20); }
  return v.slice(0, 40);
}

// ---------- speech ----------
async function speak(text: string, voice: string): Promise<Int16Array> {
  const r = await fetch("https://api.openai.com/v1/audio/speech", { method: "POST", headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "gpt-4o-mini-tts", voice, input: text, response_format: "pcm", instructions: "A customer in Oman ordering at a cafe drive-thru from their car, speaking casual Omani Gulf Arabic (or English if the words are English), natural pace, as people really talk." }) });
  if (!r.ok) throw new Error("tts " + r.status);
  const b = new Uint8Array(await r.arrayBuffer());
  const out = new Int16Array(Math.floor(b.byteLength / 2));
  const dv = new DataView(b.buffer, b.byteOffset, out.length * 2);
  for (let i = 0; i < out.length; i++) out[i] = dv.getInt16(i * 2, true);
  return out;
}
// car-cabin noise: low rumble + hiss, about 15 dB under the voice; 0.4 s of it before and 0.8 s after the words
function withNoise(pcm: Int16Array, noise: boolean): Int16Array {
  const pre = 9600, post = 19200, out = new Int16Array(pre + pcm.length + post);
  let rms = 0; for (let i = 0; i < pcm.length; i++) rms += pcm[i] * pcm[i]; rms = Math.sqrt(rms / Math.max(1, pcm.length));
  const amp = noise ? rms * 0.18 : 0; let lp = 0;
  for (let i = 0; i < out.length; i++) {
    const v = i >= pre && i < pre + pcm.length ? pcm[i - pre] : 0;
    const w = Math.random() * 2 - 1; lp = lp * 0.995 + w * 0.05;
    out[i] = Math.max(-32768, Math.min(32767, v + amp * (lp * 6 + w * 0.35)));
  }
  return out;
}
const b64 = (a: Int16Array) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

// ---------- one case ----------
async function runCase(c: Case, voice: string, noise: boolean, items: any[], legacy = false) {
  const t0 = Date.now();
  const kr = await fetch(`${URL0}/functions/v1/voice-order`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: "camel-test", realtime: true, mode: "car", lang: "ar" }) });
  const cfg = await kr.json();
  if (!cfg.key) throw new Error("key " + JSON.stringify(cfg).slice(0, 120));
  const byId = new Map(items.map((i) => [i.id, i]));
  const cart: { id: string; qty: number; opts: Record<string, string[]> }[] = [];
  const det: Record<string, string> = {};
  const heard: string[] = [], replies: string[] = [], tools: string[] = [];
  let finished: boolean | null = null;
  let addsTurn = { k: -1, s: new Set<string>() };
  const missing = (list: string[]) => list.filter((k) => !det[k]);
  const tool = (name: string, a: any) => {
    if (name === "add_item" || name === "remove_item") {
      let m = cfg.menu[Number(a.item) - 1], it = m && byId.get(m.id);
      if (!it) return { ok: false, error: "not on the menu" };
      if (name === "remove_item") { const i = cart.findIndex((l) => l.id === it.id); if (i >= 0) cart.splice(i, 1); return { ok: true }; }
      const best = legacy ? (saidOk(String(a.said || ""), it, heard) ? it : null) : pickItem(String(a.said || ""), it, heard, cfg.menu.map((x: any) => byId.get(x.id)));
      if (!best) return { ok: false, error: "the customer did not clearly ask for this item; ask them to repeat (ما سمعتك زين، عيد؟)" };
      if (best !== it) { it = best; m = cfg.menu.find((x: any) => x.id === best.id) || { groups: [] }; a = { ...a, options: {} }; }
      if (it.is_available === false) return { ok: false, error: "sold out today" };
      const opts: Record<string, string[]> = {};
      const og = it.options || [];
      (m.groups || []).forEach((g: any, gi: number) => { const full = og.find((x: any) => x.id === g.id) || { choices: [] }; const v = ([] as any[]).concat((a.options || {})[String(gi + 1)] ?? []).map((x: number) => g.choices[Number(x) - 1]).filter((cid: string) => cid && (legacy || choiceHeard((full.choices || []).find((x: any) => x.id === cid) || {}, heard))); if (v.length) opts[g.id] = v; });
      const sized = og.some((g: any) => (g.choices || []).some((c: any) => c.pieces));
      let qty = Math.max(1, Math.min(20, parseInt(a.qty) || 1));
      if (!legacy) qty = sizeFromHeard(it, og, opts, qty, heard);
      if (!legacy && heard.length && dropsIt(it, heard[heard.length - 1])) return { ok: false, error: "the customer just asked to remove this item; do not add it" };
      if (!legacy && heard.length && cart.some((l) => l.id === it.id) && !mentions(it, heard[heard.length - 1])) return { ok: true, note: "already in the cart, nothing added" };
      const need = (it.options || []).find((g: any) => g.required && g.type !== "multi" && g.type !== "pieces" && !(opts[g.id] || []).length);
      if (need) return { ok: false, ask: { option: need.name_ar, choices: (need.choices || []).map((x: any) => x.name_ar) } };
      if ((it.options || []).some((g: any) => g.type === "pieces" && g.required)) return { ok: false, error: "the customer picks the flavours of this box on the screen (button shown); tell them briefly" };
      const hq = legacy ? 0 : heardQty(it, heard, sized, items);
      if (hq) qty = hq; else if (!legacy && sized && og.some((g: any) => (g.choices || []).some((c: any) => c.pieces === qty))) qty = 1;
      else if (!legacy && qty > 1 && !qtySaid(it, heard)) qty = 1;
      const sig = it.id + "|" + qty + "|" + JSON.stringify(opts);
      if (addsTurn.k !== heard.length) addsTurn = { k: heard.length, s: new Set() };
      if (addsTurn.s.has(sig)) return { ok: true, added: it.name_ar, note: "already added" };
      addsTurn.s.add(sig);
      const same = cart.find((l) => l.id === it.id && JSON.stringify(l.opts) === JSON.stringify(opts));
      if (same) same.qty += qty; else cart.push({ id: it.id, qty, opts });
      return { ok: true, added: it.name_ar, missing: missing(["name", "phone", "car_make", "car_color", "car_plate"]) };
    }
    if (name === "set_customer") {
      if (!legacy) a = { ...a, car_plate: a.car_plate || a.plate, car_color: a.car_color || a.color || a.colour, car_make: a.car_make || a.car || a.make, phone: a.phone || a.mobile };
      const bad: string[] = [];
      for (const f of ["name", "phone", "car_make", "car_color", "car_plate"]) if (a[f]) { let v = cleanField(f, String(a[f])); if (f === "phone" && !(validField(f, v) && detailHeard(f, v, heard))) v = phoneFromHeard(heard) || v; if (validField(f, v) && detailHeard(f, v, heard)) det[f] = v; else bad.push(f); }
      if (bad.length) return { ok: false, error: "not saved: " + bad.join(", ") + " (not clearly heard, or a phone that is not 8 digits starting with 7 or 9) - never guess details; ask the customer to say it again slowly", missing: missing(["name", "phone", "car_make", "car_color", "car_plate"]) };
      return { ok: true, missing: missing(["name", "phone", "car_make", "car_color", "car_plate"]) };
    }
    if (name === "finish_order") { if (!cart.length) { finished = false; return { ok: false, error: "cart is empty" }; } const n = missing(["phone", "car_plate"]); if (n.length) { finished = false; return { ok: false, missing: n }; } finished = true; return { ok: true }; }
    return { ok: false, error: "unknown tool" };
  };

  const ws = new WebSocket(`wss://api.openai.com/v1/realtime?model=${encodeURIComponent(cfg.model)}`, ["realtime", "openai-insecure-api-key." + cfg.key]);
  const send = (o: unknown) => ws.send(JSON.stringify(o));
  let waiter: ((m: any) => void) | null = null; const queue: any[] = [];
  ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (waiter) { const w = waiter; waiter = null; w(m); } else queue.push(m); };
  const next = (ms: number) => new Promise<any>((res, rej) => { if (queue.length) return res(queue.shift()); const t = setTimeout(() => { waiter = null; rej(new Error("timeout")); }, ms); waiter = (m) => { clearTimeout(t); res(m); }; });
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = (e: any) => rej(new Error("ws " + (e?.message || ""))); setTimeout(() => rej(new Error("ws timeout")), 10000); });
  // the test drives turns itself: no voice-activity detection
  send({ type: "session.update", session: { type: "realtime", audio: { input: { turn_detection: null } } } });

  let turnNo = 0;
  // one response round, answering tool calls until the assistant just talks
  const respond = async () => {
    send({ type: "response.create" });
    for (let round = 0; round < 6; round++) {
      const calls: any[] = [];
      for (;;) {
        const m = await next(25000);
        if (m.type === "conversation.item.input_audio_transcription.completed" && m.transcript) heard.push(m.transcript.trim());
        else if (m.type === "response.function_call_arguments.done") calls.push(m);
        else if (m.type === "response.output_audio_transcript.done" && m.transcript) replies.push(m.transcript);
        else if (m.type === "error") throw new Error("rt " + JSON.stringify(m.error).slice(0, 160));
        else if (m.type === "response.done") { const st = m.response?.status; if (st === "failed") throw new Error("rt failed " + JSON.stringify(m.response?.status_details || {}).slice(0, 160)); break; }
      }
      if (!calls.length) return;
      for (let i = 0; i < 12 && heard.length < turnNo; i++) { try { const m = await next(100); if (m.type === "conversation.item.input_audio_transcription.completed" && m.transcript) heard.push(m.transcript.trim()); else queue.push(m); } catch { /* none yet */ } }
      for (const c0 of calls) { let a = {}; try { a = JSON.parse(c0.arguments || "{}"); } catch { /* bad args */ } const out = tool(c0.name, a); tools.push(c0.name + " " + JSON.stringify(a) + " => " + JSON.stringify(out)); send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: c0.call_id, output: JSON.stringify(out) } }); }
      send({ type: "response.create" });
    }
  };
  try {
    for (const said of c.t) {
      turnNo++;
      const pcm = withNoise(await speak(said, voice), noise);
      for (let i = 0; i < pcm.length; i += 24000) send({ type: "input_audio_buffer.append", audio: b64(pcm.subarray(i, i + 24000)) });
      send({ type: "input_audio_buffer.commit" });
      await respond();
    }
    for (let i = 0; i < 15 && heard.length < turnNo; i++) { try { const m = await next(100); if (m.type === "conversation.item.input_audio_transcription.completed" && m.transcript) heard.push(m.transcript.trim()); } catch { /* none */ } }
  } finally { try { ws.close(); } catch { /* closed */ } }
  return { cart: cart.map((l) => ({ name: byId.get(l.id)?.name_ar, qty: l.qty, size: Object.values(l.opts).flat().map((x) => x === "p12" ? "12" : x === "p6" ? "6" : x).join(",") })), det, heard, replies, tools, finished, model: cfg.model, ms: Date.now() - t0 };
}

// ---------- scoring ----------
const colour: Record<string, string> = { بيضاء: "ابيض", ابيض: "ابيض", سوداء: "اسود", اسود: "اسود", رماديه: "رمادي", رمادي: "رمادي", حمراء: "احمر", احمر: "احمر", فضيه: "فضي", فضي: "فضي" };
const n1 = (s: string) => nrm(s).join(" ");
function score(c: Case, got: any) {
  const why: string[] = [];
  const want = (c.i || []).map(([n, q, s]) => ({ n, q, s: s || "" }));
  const have = got.cart.map((l: any) => ({ n: l.name, q: l.qty, s: l.size || "" }));
  for (const w of want) { const h = have.find((x: any) => x.n === w.n); if (!h) why.push("missing " + w.n); else { if (h.q !== w.q) why.push(`qty ${w.n} ${h.q}≠${w.q}`); if (w.s && h.s !== w.s) why.push(`size ${w.n} ${h.s}≠${w.s}`); } }
  for (const h of have) if (!want.find((w) => w.n === h.n)) why.push("extra " + h.n);
  if (c.x && have.length) why.push("should add nothing");
  for (const [k, v] of Object.entries(c.d || {})) {
    const g = String(got.det[k] || "");
    if (k === "phone") { if (g.replace(/\D/g, "") !== v) why.push(`phone ${g}≠${v}`); }
    else if (k === "car_plate") { const dg = g.replace(/\D/g, ""), dv = v.replace(/\D/g, ""); if (dg !== dv) why.push(`plate ${g}≠${v}`); }
    else if (k === "car_color") { const a = colour[n1(g)] || n1(g), b = colour[n1(v)] || n1(v); if (a !== b) why.push(`colour ${g}≠${v}`); }
    else { const opts = v.split("|").map(n1), gg = n1(g) + " " + g.toLowerCase(); if (!opts.some((o) => gg.includes(o))) why.push(`${k} ${g}≠${v}`); }
  }
  if (c.f !== undefined && Boolean(got.finished) !== c.f) why.push("finish " + got.finished + "≠" + c.f);
  return why;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: true });
  const body = await req.json().catch(() => ({}));
  const { data: tk } = await admin.from("voice_eval_cfg").select("token").eq("token", String(body.token || "")).maybeSingle();
  if (!tk) return json({ error: "forbidden" }, 403);
  const from = Math.max(0, Number(body.from) || 0), to = Number(body.to) || 1000;
  const { data: rows } = await admin.from("voice_eval_cases").select("n, c").gte("n", from).lt("n", to).order("n");
  const run = String(body.run || new Date().toISOString().slice(0, 16));
  const { data: r } = await admin.from("restaurants").select("id").eq("slug", "camel-test").single();
  const { data: items } = await admin.from("menu_items").select("id, name_ar, name_en, is_available, options").eq("restaurant_id", r!.id);
  const out = [];
  for (const row0 of rows || []) {
    const k = row0.n, c = row0.c as Case, voice = body.voice || VOICES[k % VOICES.length], noise = body.noise ?? (k % 2 === 1);
    let got: any = null, why: string[] = [], err = "";
    try { got = await runCase(c, voice, noise, items || [], !!body.legacy); why = score(c, got); } catch (e) { err = String((e as Error).message || e).slice(0, 300); why = ["error"]; }
    const row = { run, case_id: c.id, grp: c.g, voice, noise, passed: !why.length, why, said: c.t, got, error: err || null };
    out.push(row);
    await admin.from("voice_evals").insert(row);
  }
  return json({ run, passed: out.filter((x) => x.passed).length, total: out.length, rows: out.map((x) => ({ id: x.case_id, ok: x.passed, why: x.why, err: x.error })) });
});
