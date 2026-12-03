// Voice ordering: turns what the customer said into cart actions for the menu page.
// GET  -> { server: true|false }  (true when an OpenAI key is set; otherwise the page uses the phone's own speech recognition)
// POST { slug, audio (base64), mime, lang, pending, cart } or { slug, text, ... }
//   -> { transcript, actions: [{type:'add', id, qty, opts, note} | {type:'remove', id} | {type:'info', field, value} | {type:'checkout'}], ask }
// Secrets: OPENAI_API_KEY (required for server mode), VOICE_MODEL (default gpt-4.1-mini), VOICE_STT_MODEL (default gpt-4o-transcribe).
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
const STT = Deno.env.get("VOICE_STT_MODEL") || "gpt-4o-transcribe";

// simple per-instance limit: 20 requests / 5 minutes per caller
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < 300_000);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 20;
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

type Item = { id: string; name_ar: string; name_en: string; is_available: boolean; options: any[] | null };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "GET") return json({ server: !!KEY });
  if (req.method !== "POST") return json({ error: "METHOD" }, 405);
  if (!KEY) return json({ error: "NOT_CONFIGURED" }, 503);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "anon";
  if (limited(ip)) return json({ error: "RATE_LIMIT" }, 429);

  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "BAD_REQUEST" }, 400); }
  const { data: r } = await admin.from("restaurants").select("id, slug, name_en, is_open, is_suspended").eq("slug", String(body.slug || "")).maybeSingle();
  if (!r || r.is_suspended) return json({ error: "NOT_FOUND" }, 404);
  const { data: menu } = await admin.from("menu_items").select("id, name_ar, name_en, is_available, options").eq("restaurant_id", r.id);
  const items = (menu || []) as Item[];

  // 1) speech -> text
  let transcript = String(body.text || "").slice(0, 600);
  if (!transcript && body.audio) {
    const bytes = Uint8Array.from(atob(String(body.audio)), (c) => c.charCodeAt(0));
    if (bytes.length > 4_000_000) return json({ error: "TOO_LONG" }, 413);
    const mime = String(body.mime || "audio/webm").split(";")[0];
    const ext = mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : "webm";
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: mime }), "order." + ext);
    fd.append("model", STT);
    fd.append("prompt", "طلب من مطعم في عُمان باللهجة الخليجية. أسماء الأصناف: " + items.slice(0, 120).map((i) => `${i.name_ar} (${i.name_en})`).join("، "));
    const tr = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${KEY}` }, body: fd });
    if (!tr.ok) return json({ error: "STT_FAILED", status: tr.status }, 502);
    transcript = String((await tr.json()).text || "").trim();
  }
  if (!transcript) return json({ transcript: "", actions: [], ask: null });

  // 2) text -> actions, limited to this menu
  const compact = items.map((i) => ({
    id: i.id, ar: i.name_ar, en: i.name_en, available: i.is_available,
    options: (i.options || []).map((g: any) => ({ id: g.id, ar: g.name_ar, en: g.name_en, type: g.type || "single", required: !!g.required, choices: (g.choices || []).map((c: any) => ({ id: c.id, ar: c.name_ar, en: c.name_en })) })),
  }));
  const system = `You turn a restaurant customer's spoken order (usually Gulf/Omani Arabic, sometimes English or mixed) into JSON cart actions.
Return ONLY JSON: {"actions":[...],"ask":null|{"item_id","group_id","qty","opts","note"}}.
Action types:
- {"type":"add","id":"<menu item id>","said":"<the exact words the customer used for this item>","qty":n,"opts":{"<group id>":["<choice id>"]},"note":"<short note in the customer's language or empty>"}
- {"type":"remove","id":"<menu item id>"}
- {"type":"info","field":"name"|"phone"|"car_plate"|"car_make"|"car_color","value":"..."}  (phone: digits only; car_make like "Toyota Land Cruiser"; car_color in Arabic like "أبيض")
- {"type":"checkout"} when the customer says they are done.
- {"type":"unknown","said":"<the words>"} for something the customer asked for that is NOT on this menu.
Rules: use ONLY ids from the menu below; never invent items or choices. NEVER replace a requested item with a different one (if they ask for Americano and there is no Americano, return "unknown", do not add Karak or anything else). Only match when the menu item is clearly the same drink/food (spelling, Arabic/English, hot/iced wording can differ). Pick the item whose name best matches what was said (e.g. "امريكانو" is the plain Americano, not the iced one unless "آيس/بارد" is said).
Put modifiers that are not menu options (sugar, no ice, extra hot...) in "note". Quantity words: واحد=1, اثنين/ثنتين/كوبين=2, ثلاثة=3, etc. A number followed by قطع/قطعة/حبة refers to a pieces/size choice, not the quantity.
If a required single-choice option was not said, add the item with that group left out of "opts" (the app will ask). Never fill "pieces" groups.
If the customer answers a pending question (given below) with just a choice, return {"type":"add"} for that pending item with the chosen option.`;
  const user = JSON.stringify({ said: transcript, pending: body.pending || null, cart: body.cart || [], menu: compact });
  const ai = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, temperature: 0, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  if (!ai.ok) return json({ transcript, actions: [], ask: null, error: "AI_FAILED" });
  let out: any = {};
  try { out = JSON.parse((await ai.json()).choices?.[0]?.message?.content || "{}"); } catch { out = {}; }

  // 3) keep only valid actions
  const byId = new Map(items.map((i) => [i.id, i]));
  const validOpts = (it: Item, o: any) => {
    const res: Record<string, string[]> = {};
    for (const g of it.options || []) {
      if (g.type === "pieces") continue;
      const v = (Array.isArray(o?.[g.id]) ? o[g.id] : []).filter((cid: string) => (g.choices || []).some((c: any) => c.id === cid));
      if (v.length) res[g.id] = g.type === "multi" ? v : [v[0]];
    }
    return res;
  };
  const actions: any[] = [];
  for (const a of Array.isArray(out.actions) ? out.actions.slice(0, 30) : []) {
    if (a?.type === "add" && byId.has(a.id) && a.said && !resembles(String(a.said), byId.get(a.id)!)) actions.push({ type: "unknown", said: String(a.said).slice(0, 60) });
    else if (a?.type === "add" && byId.has(a.id)) actions.push({ type: "add", id: a.id, qty: Math.max(1, Math.min(20, parseInt(a.qty) || 1)), opts: validOpts(byId.get(a.id)!, a.opts), note: String(a.note || "").slice(0, 120) });
    else if (a?.type === "remove" && byId.has(a.id)) actions.push({ type: "remove", id: a.id });
    else if (a?.type === "info" && ["name", "phone", "car_plate", "car_make", "car_color"].includes(a.field) && a.value)
      actions.push({ type: "info", field: a.field, value: a.field === "phone" ? String(a.value).replace(/\D/g, "").slice(0, 15) : String(a.value).slice(0, 40) });
    else if (a?.type === "checkout") actions.push({ type: "checkout" });
    else if (a?.type === "unknown" && a.said) actions.push({ type: "unknown", said: String(a.said).slice(0, 60) });
  }
  return json({ transcript, actions, ask: null });
});
