// Voice ordering: turns what the customer said into cart actions for the menu page.
// GET  -> { server: true|false }  (true when an OpenAI key is set; otherwise the page uses the phone's own speech recognition)
// POST { slug, audio (base64), mime, lang, previous, details, asked, pending, cart } or { slug, text, ... }
// POST { slug, say, lang } -> audio/mpeg of the app's spoken reply
//   -> { transcript, actions: [{type:'add', id, qty, opts, note} | {type:'remove', id} | {type:'info', field, value} | {type:'checkout'} | {type:'unknown', said}], ask }
// Secrets: OPENAI_API_KEY (required for server mode), VOICE_MODEL (default gpt-4.1-mini), VOICE_STT_MODEL (default gpt-4o-mini-transcribe), VOICE_TTS_MODEL (default gpt-4o-mini-tts), VOICE_TTS_VOICE (default coral).
// The audio is never stored. Every id the AI returns is checked against the restaurant's real menu.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const KEY = Deno.env.get("OPENAI_API_KEY") || "";
const MODEL = Deno.env.get("VOICE_MODEL") || "gpt-4.1-mini";
const STT = Deno.env.get("VOICE_STT_MODEL") || "gpt-4o-mini-transcribe";
const TTS = Deno.env.get("VOICE_TTS_MODEL") || "gpt-4o-mini-tts";
const VOICE = Deno.env.get("VOICE_TTS_VOICE") || "coral";

// simple per-instance limit: 40 requests / 5 minutes per caller
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < 300_000);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 40;
}
const ttsMem = new Map<string, Uint8Array>();

// the words the AI says it heard for an item must really be in what the customer said (no items from silence, noise or earlier phrases)
function heard(said: string, transcript: string) {
  const s = normA(said).filter((w) => !GENERIC.has(w)); if (!s.length) return false;
  const t = normA(transcript);
  return s.some((a) => t.some((b) => a === b || (Math.min(a.length, b.length) >= 4 && lev(a, b) <= Math.max(1, Math.floor(Math.min(a.length, b.length) / 4))) || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)))));
}

// the item name must really resemble what the customer said, so the AI cannot swap Americano for Karak
const normA = (x: string) => String(x || "").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).map((w) => w.replace(/^(وال|بال|ال|و)(?=.{3,})/, "")).filter((w) => w.length >= 3);
function lev(a: string, b: string) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
const GENERIC = new Set(["ايس", "iced", "ice", "hot", "حار", "بارد", "ساخن", "كبير", "صغير", "large", "small", "cold"]);
function resembles(said: string, it: { name_ar: string; name_en: string }) {
  const s = normA(said).filter((w) => !GENERIC.has(w)); if (!s.length) return true;
  const n = [...normA(it.name_ar), ...normA(it.name_en)].filter((w) => !GENERIC.has(w));
  return s.some((a) => n.some((b) => a === b || (Math.min(a.length, b.length) >= 4 && lev(a, b) <= Math.max(1, Math.floor(Math.min(a.length, b.length) / 4))) || (b.length >= 4 && (a.startsWith(b) || b.startsWith(a)))));
}

// tidy customer details: digits to 0-9, Omani phone without country code, plate as "1234 AB"
const AD: Record<string, string> = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9", "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9" };
function cleanInfo(field: string, v: string) {
  v = v.replace(/[٠-٩۰-۹]/g, (d) => AD[d]).trim();
  if (field === "phone") { let d = v.replace(/\D/g, ""); if (d.startsWith("00968")) d = d.slice(5); else if (d.startsWith("968") && d.length === 11) d = d.slice(3); return d.slice(0, 15); }
  if (field === "car_plate") { const m = v.match(/(\d{1,5})\s*([A-Za-z\u0621-\u064a](?:\s?[A-Za-z\u0621-\u064a])?)?/); return m ? (m[1] + (m[2] ? " " + m[2].replace(/\s+/g, " ").toUpperCase() : "")) : v.slice(0, 20); }
  return v.slice(0, 40);
}

type Item = { id: string; name_ar: string; name_en: string; is_available: boolean; options: any[] | null };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "GET") return json({ server: !!KEY });
  if (req.method !== "POST") return json({ error: "METHOD" }, 405);
  if (!KEY) return json({ error: "NOT_CONFIGURED" }, 503);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "anon";
  const t0 = Date.now();
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "BAD_REQUEST" }, 400); }
  if (limited(body.say ? ip + "|say" : ip)) return json({ error: "RATE_LIMIT" }, 429);
  const { data: r } = await admin.from("restaurants").select("id, slug, name_en, is_open, is_suspended").eq("slug", String(body.slug || "")).maybeSingle();
  if (!r || r.is_suspended) return json({ error: "NOT_FOUND" }, 404);
  if (body.diag) { try { await admin.from("voice_logs").insert({ restaurant_id: r.id, kind: "diag", ai: body.diag }); } catch { /* ignore */ } return json({ ok: true }); }

  // spoken reply: the app's short confirmation or question, read out in a friendly Gulf voice
  if (body.say) {
    const text = String(body.say).slice(0, 220);
    const ar = body.lang !== "en";
    const mkey = (ar ? "ar|" : "en|") + text;
    const hit = ttsMem.get(mkey);
    if (hit) return new Response(hit, { headers: { ...cors, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
    const sp = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: TTS, voice: VOICE, input: text, response_format: "mp3",
        instructions: ar
          ? "Read this in spoken Omani Gulf Arabic dialect (Khaleeji), exactly as written, NOT Modern Standard Arabic: like a young Omani cashier at a drive-thru cafe in Muscat, friendly and casual. Fast pace, short and energetic, no pauses between sentences, no formal tone."
          : "Warm, quick, friendly cafe cashier.",
      }),
    });
    if (!sp.ok) return json({ error: "TTS_FAILED", status: sp.status }, 502);
    const audio = new Uint8Array(await sp.arrayBuffer());
    if (ttsMem.size > 300) ttsMem.clear();
    ttsMem.set(mkey, audio);
    return new Response(audio, { headers: { ...cors, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  }
  const { data: menu } = await admin.from("menu_items").select("id, name_ar, name_en, is_available, options").eq("restaurant_id", r.id);
  const items = (menu || []) as Item[];

  // 1) speech -> text
  let transcript = String(body.text || "").slice(0, 600), raw = "";
  const tm: Record<string, number> = { start: Date.now() - t0 };
  if (!transcript && body.audio) {
    const bytes = Uint8Array.from(atob(String(body.audio)), (c) => c.charCodeAt(0));
    if (bytes.length > 4_000_000) return json({ error: "TOO_LONG" }, 413);
    const mime = String(body.mime || "audio/webm").split(";")[0];
    const ext = mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : "webm";
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: mime }), "order." + ext);
    fd.append("model", STT);
    // no menu names in this prompt: on quiet audio the speech-to-text model repeats them as if they were said
    fd.append("prompt", "زبون يطلب من سيارته بلهجة عمانية. الأرقام بالأرقام.");
    const ts = Date.now();
    const tr = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${KEY}` }, body: fd });
    if (!tr.ok) return json({ error: "STT_FAILED", status: tr.status }, 502);
    transcript = String((await tr.json()).text || "").trim();
    raw = transcript; tm.stt = Date.now() - ts; tm.kb = Math.round(bytes.length / 1024);
    // speech-to-text sometimes returns its own prompt back when it only heard noise
    if (/زبون يطلب|بلهجة عمانية|الأرقام بالأرقام/.test(transcript)) transcript = "";
  }
  // speech-to-text often glues "بدي اثنين" / "ابي ثنين" into one word ("بدخنين", "بدنين", "ابثنين")
  transcript = transcript.replace(/(^|\s)(?:بد|اب|أب)(?:ي)?[خا]?ث?نين(?=\s|$|[،.,])/g, "$1بدي اثنين").replace(/(^|\s)(?:بد|اب|أب)(?:ي)?[ثت]لاث[ةه]?(?=\s|$|[،.,])/g, "$1بدي ثلاثة");
  if (!transcript) { try { await admin.from("voice_logs").insert({ restaurant_id: r.id, kind: "empty", transcript: raw || null, asked: body.asked || null, ai: { bytes: body.audio ? String(body.audio).length : 0, mime: body.mime || null }, ms: Date.now() - t0, timing: tm }); } catch { /* ignore */ } return json({ transcript: "", actions: [], ask: null }); }

  // 2) text -> actions, limited to this menu
  // short numbers instead of long ids: the AI writes far fewer characters, so it answers much faster
  const groupsOf = (i: Item) => (i.options || []).filter((g: any) => g.type !== "pieces");
  const compact = items.map((i, k) => {
    const o: any = { n: k + 1, ar: i.name_ar, en: i.name_en };
    const g2 = groupsOf(i).map((g: any, gi: number) => ({ g: gi + 1, ar: g.name_ar, type: g.type || "single", choices: (g.choices || []).map((c: any, ci: number) => ({ c: ci + 1, ar: c.name_ar, en: c.name_en })) }));
    if (g2.length) o.options = g2;
    return o;
  });
  const idx = new Map(items.map((i, k) => [i.id, k + 1]));
  const pend = body.pending && idx.has(body.pending.item_id) ? (() => { const k = idx.get(body.pending.item_id)!; const gi = groupsOf(items[k - 1]).findIndex((g: any) => g.id === body.pending.group_id); return { item: k, group: gi + 1 }; })() : null;
  const cartN = (Array.isArray(body.cart) ? body.cart : []).filter((l: any) => idx.has(l.id)).map((l: any) => ({ item: idx.get(l.id), qty: l.qty }));
  const system = `You turn a restaurant customer's spoken order (usually Gulf/Omani Arabic, sometimes English or mixed) into JSON cart actions.
Return ONLY JSON: {"actions":[...]}.
Action types:
- {"type":"add","item":<menu item n>,"said":"<the customer's words for this item>","qty":n,"opts":{"<group g>":[<choice c>]},"note":"<short note or empty>"}
- {"type":"remove","item":<menu item n>}
- {"type":"info","field":"name"|"phone"|"car_plate"|"car_make"|"car_color","value":"..."}
- {"type":"checkout"} when the customer says they are done (خلاص، بس هذا، بس كذا، خلصت، that's all).
- {"type":"unknown","said":"<the words>"} for something the customer asked for that is NOT on this menu.
Rules: add ONLY items the customer clearly asks for in "said"; if "said" is noise, a greeting, a question or unclear, return no add actions. Use ONLY item numbers from the menu below; never invent items or choices. Omit empty fields (no empty note or opts). NEVER replace a requested item with a different one (if they ask for Americano and there is no Americano, return "unknown", do not add Karak or anything else). Only match when the menu item is clearly the same drink/food (spelling, Arabic/English, hot/iced wording can differ). Pick the item whose name best matches what was said (e.g. "امريكانو" is the plain Americano, not the iced one unless "آيس/بارد" is said).
Put modifiers that are not menu options (sugar, no ice, extra hot...) in "note". Quantity words: واحد=1, اثنين/ثنتين/ثنين/كوبين=2, ثلاثة=3, etc.; speech-to-text may glue the quantity to the verb ("بدخنين لاتيه" = بدي اثنين لاتيه = 2 lattes) - never put such words in "note". A number followed by قطع/قطعة/حبة refers to a pieces/size choice, not the quantity.
If a required single-choice option was not said, add the item with that group left out of "opts" (the app will ask). Never fill "pieces" groups.
If "asked_for" is set, the app has just asked the customer for that detail out loud: a short bare answer (a name, a number, a colour, a car) is that field, e.g. asked_for car_plate + said "٣٤٥٦ م" -> car_plate "3456 م"; asked_for name + said "محمد" -> name "محمد".
If the customer answers a pending question (given below) with just a choice, return {"type":"add"} for that pending item with the chosen option.
The customer talks continuously and the app sends one phrase at a time: "said" is the NEW phrase; "previous" is what they said just before and was ALREADY handled, so never repeat its items. Use "previous" and "known_details" only to understand fragments: e.g. previous "سيارتي لاندكروزر" + said "بيضاء رقمها 12345 ب" -> car_color أبيض and car_plate "12345 ب"; a bare colour right after talking about the car is car_color; a bare 8-digit number starting with 7 or 9 is the phone.
Customer details - always extract every one that appears, even inside a long sentence:
- name: the person's name after اسمي / انا / باسم / my name is (just the name, no extra words).
- phone: Omani mobile, 8 digits starting with 7 or 9 (drop +968 / 00968). Convert spoken or Arabic-Indic digits to 0-9 (تسعة ثمانية سبعة... -> 987...; ٩٩٨ -> 998).
- car_make: brand and/or model as said, written nicely (e.g. "تويوتا لاندكروزر", "Nissan Patrol", "لكزس").
- car_color: one colour word in Arabic (أبيض، أسود، فضي، رمادي، أحمر، أزرق، كحلي، أخضر، بني، ذهبي، بيج، عنابي...); convert English colours to Arabic.
- car_plate: 1 to 5 digits plus optional 1-2 letters (Arabic or English), e.g. "12345 ب" or "4521 AR" or "6432 ح ر". Spoken digits become numbers. Do not confuse it with the phone.
Return an "info" action for each detail found in "said" (also when it corrects a known one).
MENU (n = item number): ${JSON.stringify(compact)}`;
  const user = JSON.stringify({ said: transcript, previous: String(body.previous || "").slice(0, 600), known_details: body.details || {}, asked_for: body.asked || null, pending: pend, cart: cartN });
  const llm = ["gpt-4.1-mini", "gpt-4.1-nano", "gpt-4o-mini"].includes(body.model) ? body.model : MODEL;
  const tl = Date.now();
  const ai = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: llm, temperature: 0, max_tokens: 500, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  if (!ai.ok) return json({ transcript, actions: [], ask: null, error: "AI_FAILED" });
  let out: any = {};
  try { out = JSON.parse((await ai.json()).choices?.[0]?.message?.content || "{}"); } catch { out = {}; }
  tm.llm = Date.now() - tl;

  // 3) keep only valid actions, turning the short numbers back into real ids
  const byId = new Map(items.map((i) => [i.id, i]));
  const validOpts = (it: Item, o: any) => {
    const res: Record<string, string[]> = {};
    groupsOf(it).forEach((g: any, gi: number) => {
      const picked = Array.isArray(o?.[String(gi + 1)]) ? o[String(gi + 1)] : [];
      const v = picked.map((c: any) => (g.choices || [])[Number(c) - 1]?.id).filter(Boolean);
      if (v.length) res[g.id] = g.type === "multi" ? v : [v[0]];
    });
    return res;
  };
  const actions: any[] = [];
  for (const a0 of Array.isArray(out.actions) ? out.actions.slice(0, 30) : []) {
    const a = { ...a0, id: items[Number(a0?.item) - 1]?.id };
    if (a?.type === "add" && byId.has(a.id) && !(a.said && heard(String(a.said), transcript)) && !body.pending) continue;
    if (a?.type === "add" && byId.has(a.id) && a.said && !resembles(String(a.said), byId.get(a.id)!)) actions.push({ type: "unknown", said: String(a.said).slice(0, 60) });
    else if (a?.type === "add" && byId.has(a.id)) actions.push({ type: "add", id: a.id, qty: Math.max(1, Math.min(20, parseInt(a.qty) || 1)), opts: validOpts(byId.get(a.id)!, a.opts), note: String(a.note || "").slice(0, 120) });
    else if (a?.type === "remove" && byId.has(a.id)) actions.push({ type: "remove", id: a.id });
    else if (a?.type === "info" && ["name", "phone", "car_plate", "car_make", "car_color"].includes(a.field) && a.value)
      actions.push({ type: "info", field: a.field, value: cleanInfo(a.field, String(a.value)) });
    else if (a?.type === "checkout") actions.push({ type: "checkout" });
    else if (a?.type === "unknown" && a.said && heard(String(a.said), transcript)) actions.push({ type: "unknown", said: String(a.said).slice(0, 60) });
  }
  // keep a record of what was heard and done, to track down wrong additions
  tm.model = llm as any;
  try { await admin.from("voice_logs").insert({ restaurant_id: r.id, transcript, previous: String(body.previous || "").slice(0, 600), asked: body.asked || null, ai: out.actions || null, actions, ms: Date.now() - t0, timing: tm }); } catch { /* logging never blocks the order */ }
  return json({ transcript, actions, ask: null });
});
