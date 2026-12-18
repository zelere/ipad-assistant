// Sends web push notifications to family phones.
//   POST {action:"key"}         -> {publicKey}   (the VAPID public key phones subscribe with)
//   POST {action:"alert", id}   -> pushes an unanswered-reminder alert to every subscribed phone
//   POST {action:"test"}        -> pushes a test notification to the caller's own phones
// Only signed-in family members (rows in public.members) may call it.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import webpush from "npm:web-push@3.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function vapid() {
  const { data } = await admin.from("server_keys").select("name,value").in("name", ["vapid_public", "vapid_private"]);
  let pub = data?.find((r) => r.name === "vapid_public")?.value;
  let priv = data?.find((r) => r.name === "vapid_private")?.value;
  if (!pub || !priv) {
    const k = webpush.generateVAPIDKeys();
    // ignoreDuplicates: if two calls race, the first pair wins; re-read afterwards.
    await admin.from("server_keys").upsert(
      [{ name: "vapid_public", value: k.publicKey }, { name: "vapid_private", value: k.privateKey }],
      { onConflict: "name", ignoreDuplicates: true },
    );
    const again = await admin.from("server_keys").select("name,value").in("name", ["vapid_public", "vapid_private"]);
    pub = again.data?.find((r) => r.name === "vapid_public")?.value;
    priv = again.data?.find((r) => r.name === "vapid_private")?.value;
  }
  return { pub: pub!, priv: priv! };
}

async function send(subs: { endpoint: string; sub: webpush.PushSubscription }[], payload: unknown) {
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification(s.sub, JSON.stringify(payload), { TTL: 3600, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subs").delete().eq("endpoint", s.endpoint);
      else console.error("push failed", code, (e as Error).message);
    }
  }
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const asUser = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: userData } = await asUser.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  const email = userData.user?.email?.toLowerCase();
  if (!email) return json({ error: "not signed in" }, 401);
  const { data: member } = await asUser.rpc("is_member");
  if (member !== true) return json({ error: "not a family member" }, 403);

  let body: { action?: string; id?: string } = {};
  try { body = await req.json(); } catch { /* empty body */ }

  const keys = await vapid();
  if (body.action === "key") return json({ publicKey: keys.pub });
  webpush.setVapidDetails(URL_, keys.pub, keys.priv);

  if (body.action === "test") {
    const { data: subs } = await admin.from("push_subs").select("endpoint,sub").eq("email", email);
    const sent = await send(subs ?? [], {
      title: "Otthoni emlékeztetők",
      body: "Próbaértesítés: ezen a telefonon működnek a riasztások.",
      tag: "test",
    });
    return json({ sent });
  }

  if (body.action === "alert" && typeof body.id === "string") {
    // Claim the alert so it is pushed only once, even if called twice.
    const { data: rows } = await admin.from("alerts").update({ pushed: true })
      .eq("id", body.id).eq("pushed", false).eq("ack", false).eq("resolved", false).select();
    const a = rows?.[0];
    if (!a) return json({ sent: 0, skipped: true });
    const { data: subs } = await admin.from("push_subs").select("endpoint,sub");
    const sent = await send(subs ?? [], {
      title: a.kind === "bp_high" ? "Magas vérnyomás" : a.kind === "meds" ? "Gyógyszer: nincs kipipálva" : a.kind === "nomotion" ? "Nem volt mozgás" : a.kind === "motion_missed" ? "Nem volt mozgás, az emlékeztető kimaradt" : "Nincs válasz a kijelzőn",
      body: a.kind === "bp_high"
        ? `${a.title} (${a.time}-kor mérve).`
        : a.kind === "meds"
        ? `${a.title}: ${a.time} óta még nincs kipipálva minden gyógyszer.`
        : a.kind === "reminder" || !a.kind
        ? `${a.title} (${a.time}): ${a.count}× jelent meg, senki nem nyomta meg a Kész gombot.`
        : `${a.title}: a kijelző ${a.time} óta nem érzékelt mozgást.`,
      tag: a.id,
    });
    return json({ sent });
  }

  return json({ error: "unknown action" }, 400);
});
