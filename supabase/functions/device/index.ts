// Receives charger and battery events from the iPad's Shortcuts automations:
//   GET /functions/v1/device?key=...&event=plugged|unplugged|low
// It only records the state; the watchdog (every 5 minutes) raises and pushes the alerts,
// so a quick unplug-and-replug does not alarm anyone. Plugging in resolves open power alerts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const text = (b: string, status = 200) => new Response(b, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

Deno.serve(async (req) => {
  const u = new URL(req.url);
  let key = u.searchParams.get("key"), event = u.searchParams.get("event");
  if (req.method === "POST") {
    try { const b = await req.json(); key = b.key ?? key; event = b.event ?? event; } catch { /* query only */ }
  }
  const { data: k } = await admin.from("server_keys").select("value").eq("name", "device_key").maybeSingle();
  if (!k?.value || key !== k.value) return text("Hibás kulcs", 403);
  if (!["plugged", "unplugged", "low"].includes(event ?? "")) return text("Ismeretlen esemény", 400);

  const now = new Date().toISOString();
  const row = event === "plugged" ? { id: "display", charging: true, power_at: now, low_at: null }
    : event === "unplugged" ? { id: "display", charging: false, power_at: now }
    : { id: "display", charging: false, low_at: now };
  await admin.from("display_status").upsert(row, { onConflict: "id" });
  if (event === "plugged") {
    await admin.from("alerts").update({ resolved: true, resolved_at: now, resolved_by: "Újra töltőn" })
      .in("kind", ["unplugged", "battery_low"]).eq("resolved", false);
  }
  return text("OK");
});
