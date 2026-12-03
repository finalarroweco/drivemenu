// Emails DriveMenu when a restaurant owner asks for a new service.
// POST { request_id } with the owner's Authorization: Bearer <user JWT>.
// Needs the secrets RESEND_API_KEY and NOTIFY_EMAIL (optional NOTIFY_FROM, default "DriveMenu <onboarding@resend.dev>").
// Without them the request is still saved and shown in the admin page; the email is just skipped.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const NAMES: Record<string, string> = {
  drive_thru: "درايف ثرو · Drive-thru", tables: "طلبات الطاولات · Table ordering", pickup: "الاستلام من المحل · Pickup",
  emenu: "المنيو الإلكتروني · E-menu", pos: "نقطة البيع · POS", kds: "شاشة المطبخ · Kitchen screen",
  inventory: "المخزون · Inventory", loyalty: "الولاء والعملاء · Loyalty",
};
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "METHOD" }, 405);
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await admin.auth.getUser(jwt);
  if (!u?.user) return json({ error: "NOT_ALLOWED" }, 401);
  let body: any = {};
  try { body = await req.json(); } catch { /* ignore */ }

  const { data: r } = await admin.from("service_requests").select("*").eq("id", body.request_id || "").maybeSingle();
  if (!r) return json({ error: "NOT_FOUND" }, 404);
  const { data: m } = await admin.from("restaurant_members").select("role").eq("restaurant_id", r.restaurant_id).eq("user_id", u.user.id).maybeSingle();
  if (!m) return json({ error: "NOT_ALLOWED" }, 403);
  if (r.notified_at) return json({ sent: true, already: true });

  const KEY = Deno.env.get("RESEND_API_KEY"), TO = Deno.env.get("NOTIFY_EMAIL");
  if (!KEY || !TO) return json({ sent: false, reason: "not_configured" });

  const { data: rest } = await admin.from("restaurants").select("name_ar, name_en, slug, phone, owner_id, subscription_until").eq("id", r.restaurant_id).single();
  const { data: svc } = await admin.from("restaurant_services").select("service, active, until").eq("restaurant_id", r.restaurant_id);
  const owner = rest?.owner_id ? (await admin.auth.admin.getUserById(rest.owner_id)).data.user : null;
  const active = (svc || []).filter((s: any) => s.active && (!s.until || new Date(s.until) > new Date())).map((s: any) => NAMES[s.service] || s.service);
  const when = new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Asia/Muscat", dateStyle: "medium", timeStyle: "short" });
  const wa = String(r.contact_phone || "").replace(/\D/g, "");
  const row = (k: string, v: string) => `<tr><td style="padding:8px 12px;color:#6B6259;white-space:nowrap">${k}</td><td style="padding:8px 12px;font-weight:600">${v}</td></tr>`;
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;max-width:560px;margin:auto;color:#1C1A17">
    <div style="background:#E2552B;color:#fff;padding:18px 22px;border-radius:14px 14px 0 0"><div style="font-size:13px;opacity:.9">طلب خدمة جديد · New service request</div>
      <div style="font-size:22px;font-weight:700;margin-top:4px">${esc(NAMES[r.service] || r.service)}</div></div>
    <table style="width:100%;border-collapse:collapse;background:#FBF7F2;border-radius:0 0 14px 14px">
      ${row("المطعم", `${esc(rest?.name_ar)} · ${esc(rest?.name_en)}`)}
      ${row("الرابط", `drivemenu.app/r/${esc(rest?.slug)}`)}
      ${row("الاسم", esc(r.contact_name || "-"))}
      ${row("الجوال", `<a href="https://wa.me/${wa.length === 8 ? "968" + wa : wa}" style="color:#C2410C">${esc(r.contact_phone)}</a>`)}
      ${row("الإيميل", esc(owner?.email || "-"))}
      ${row("هاتف المطعم", esc(rest?.phone || "-"))}
      ${row("الخدمات المفعّلة", esc(active.join("، ") || "لا شي"))}
      ${row("ملاحظة", esc(r.note || "-"))}
      ${row("الوقت", esc(when))}
    </table>
    <p style="font-size:13px;color:#6B6259;margin-top:14px">فعّل الخدمة من صفحة الأدمن بعد الاتفاق مع العميل.</p></div>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: Deno.env.get("NOTIFY_FROM") || "DriveMenu <onboarding@resend.dev>",
      to: TO.split(",").map((s) => s.trim()).filter(Boolean),
      reply_to: owner?.email || undefined,
      subject: `طلب خدمة: ${NAMES[r.service] || r.service} · ${rest?.name_ar || rest?.name_en || ""}`,
      html,
    }),
  });
  if (!res.ok) return json({ sent: false, reason: "email_failed", status: res.status }, 502);
  await admin.from("service_requests").update({ notified_at: new Date().toISOString() }).eq("id", r.id);
  return json({ sent: true });
});
