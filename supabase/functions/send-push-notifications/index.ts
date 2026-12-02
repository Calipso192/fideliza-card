import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ "Content-Type": "application/json" }, corsHeaders)
  });
}

function getLimaDateParts() {
  const nowLima = new Date(Date.now() - 5 * 60 * 60 * 1000);
  const year = String(nowLima.getUTCFullYear());
  const month = String(nowLima.getUTCMonth() + 1).padStart(2, "0");
  const day = String(nowLima.getUTCDate()).padStart(2, "0");
  return { year, monthDay: month + "-" + day, nowMs: Date.now() };
}

async function sendOnePush(
  supabaseAdmin: ReturnType<typeof createClient>,
  sub: { id: string; endpoint: string; p256dh: string; auth: string },
  payload: { title: string; body: string; url?: string; tag?: string }
) {
  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth }
      },
      JSON.stringify(payload),
      {
        TTL: 86400,
        urgency: "high"
      }
    );
    return { ok: true, error: "" };
  } catch (err: unknown) {
    const statusCode = (err as { statusCode?: number })?.statusCode;
    const message = (err as { message?: string })?.message || "push_error";
    if (statusCode === 404 || statusCode === 410) {
      await supabaseAdmin.from("push_subscriptions").delete().eq("id", sub.id);
    }
    return { ok: false, error: statusCode ? statusCode + ":" + message : message };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonRes({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || serviceKey;
  if (!supabaseUrl || !serviceKey) {
    return jsonRes({ error: "Missing Supabase env" }, 500);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceKey);

  const { data: vapid, error: vapidErr } = await supabaseAdmin.rpc("rpc_internal_get_vapid_keys");
  if (vapidErr || !vapid || !vapid.publicKey || !vapid.privateKey) {
    return jsonRes({ error: "VAPID keys not configured" }, 500);
  }
  webpush.setVapidDetails(vapid.subject || "mailto:admin@fidelizacard.app", vapid.publicKey, vapid.privateKey);

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const mode = String(body.mode || "promotion");
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const cronSecretHeader = (req.headers.get("x-cron-secret") || "").trim();

  if (mode === "promotion") {
    if (!token) {
      return jsonRes({ error: "Unauthorized" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: "Bearer " + token } }
    });

    const { data: staff, error: staffErr } = await userClient
      .from("local_staff")
      .select("id, local_id, role")
      .eq("is_active", true)
      .in("role", ["owner", "cashier"])
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (staffErr || !staff) {
      return jsonRes({ error: "Not authorized staff", detail: staffErr?.message || "" }, 403);
    }

    const { data: local } = await supabaseAdmin
      .from("locales")
      .select("id, name, target_stamps")
      .eq("id", staff.local_id)
      .single();

    const allowedSegments = new Set(["all", "near_reward", "inactive", "birthday"]);
    const rawSegment = String(body.target_segment || "all");
    const segment = allowedSegments.has(rawSegment) ? rawSegment : "all";
    const title = String(body.title || (local?.name || "Nueva oferta")).trim().slice(0, 80);
    const msgBody = String(body.body || "Tienes una nueva promocion esperandote.").trim().slice(0, 240);

    const { data: subs } = await supabaseAdmin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth, customer_id, customers(id, stamps, birthdate, last_stamp_at)")
      .eq("local_id", staff.local_id);

    const { monthDay, nowMs } = getLimaDateParts();
    const promoTag = "promo-" + staff.local_id + "-" + String(Date.now());
    let sent = 0;
    let failed = 0;
    let firstError = "";

    for (const row of subs || []) {
      const cust = Array.isArray(row.customers) ? row.customers[0] : row.customers;
      if (!cust) continue;

      if (segment === "near_reward") {
        const target = local?.target_stamps || 8;
        if (Number(cust.stamps || 0) < target - 2) continue;
      } else if (segment === "inactive") {
        if (!cust.last_stamp_at) continue;
        const diffDays = (nowMs - new Date(cust.last_stamp_at).getTime()) / (1000 * 60 * 60 * 24);
        if (diffDays < 5) continue;
      } else if (segment === "birthday") {
        if (!cust.birthdate || String(cust.birthdate).slice(5, 10) !== monthDay) continue;
      }

      const res = await sendOnePush(supabaseAdmin, row, {
        title: title,
        body: msgBody,
        url: "./",
        tag: promoTag
      });
      if (res.ok) {
        sent++;
      } else {
        failed++;
        if (!firstError) firstError = res.error;
      }
    }

    return jsonRes({ success: true, sent, failed, firstError });
  }

  if (mode === "daily_reminders") {
    const validCron = Boolean(vapid.cronSecret && cronSecretHeader === vapid.cronSecret);
    if (token !== serviceKey && !validCron) {
      return jsonRes({ error: "Forbidden" }, 403);
    }

    const { year, monthDay, nowMs } = getLimaDateParts();
    const { data: subs } = await supabaseAdmin
      .from("push_subscriptions")
      .select("id, local_id, customer_id, endpoint, p256dh, auth, customers(id, name, stamps, cycle, birthdate, last_stamp_at), locales(id, name, target_stamps, reward_description)");

    let sent = 0;

    for (const row of subs || []) {
      const cust = Array.isArray(row.customers) ? row.customers[0] : row.customers;
      const loc = Array.isArray(row.locales) ? row.locales[0] : row.locales;
      if (!cust || !loc) continue;

      if (cust.birthdate && String(cust.birthdate).slice(5, 10) === monthDay) {
        const { data: existing } = await supabaseAdmin
          .from("notification_log")
          .select("id")
          .eq("local_id", row.local_id)
          .eq("customer_id", cust.id)
          .eq("notif_type", "birthday")
          .eq("ref_key", year)
          .maybeSingle();

        if (!existing) {
          const res = await sendOnePush(supabaseAdmin, row, {
            title: "Feliz cumpleanos, " + cust.name + "!",
            body: "Ven hoy a celebrar con nosotros en " + loc.name + " y reclama tu cortesia.",
            url: "./",
            tag: "birthday-" + year
          });
          if (res.ok) {
            await supabaseAdmin.from("notification_log").insert({
              local_id: row.local_id,
              customer_id: cust.id,
              notif_type: "birthday",
              ref_key: year
            });
            sent++;
          }
        }
      }

      if (cust.last_stamp_at) {
        const diffDays = (nowMs - new Date(cust.last_stamp_at).getTime()) / (1000 * 60 * 60 * 24);
        let notifType = "";
        let title = "";
        let msgBody = "";

        if (diffDays >= 10 && diffDays < 30) {
          notifType = "inactive_10d";
          const rem = Math.max(0, Number(loc.target_stamps || 8) - Number(cust.stamps || 0));
          title = "Te extranamos en " + loc.name + "!";
          msgBody = "Solo te faltan " + rem + " sellos para reclamar tu " + loc.reward_description + ".";
        } else if (diffDays >= 5 && diffDays < 10) {
          notifType = "inactive_5d";
          title = "Con antojo hoy?";
          msgBody = "Tienes " + (cust.stamps || 0) + " sellos esperandote en " + loc.name + ". Vuelve por tu favorito!";
        }

        if (notifType) {
          const refKey = "cycle_" + String(cust.cycle || 1);
          const { data: existing } = await supabaseAdmin
            .from("notification_log")
            .select("id")
            .eq("local_id", row.local_id)
            .eq("customer_id", cust.id)
            .eq("notif_type", notifType)
            .eq("ref_key", refKey)
            .maybeSingle();

          if (!existing) {
            const res = await sendOnePush(supabaseAdmin, row, {
              title,
              body: msgBody,
              url: "./",
              tag: notifType + "-" + refKey
            });
            if (res.ok) {
              await supabaseAdmin.from("notification_log").insert({
                local_id: row.local_id,
                customer_id: cust.id,
                notif_type: notifType,
                ref_key: refKey
              });
              sent++;
            }
          }
        }
      }
    }

    return jsonRes({ success: true, sent });
  }

  return jsonRes({ error: "Unknown mode" }, 400);
});
