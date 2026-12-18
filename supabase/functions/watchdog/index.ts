// Server backup for the "no movement" checks, so they alert even when the wall display is off or offline.
// Called every 5 minutes by pg_cron (see migration watchdog_cron) with the x-watchdog-key header.
// For each active task of type "nomotion", or "motion" with fallback "alert", whose end time passed
// a few minutes ago with no log for today: if the display recorded no movement since the start time,
// it writes the day's log and an alert, and pushes the alert to every subscribed phone.
// The display does the same check itself; ids are shared (date_taskId), so whichever runs first wins.
// It also backs up the medicine alarm: a reminder shown today whose medicines are still unticked
// alert_min (+grace) minutes after it first appeared.
// And it watches the iPad: unplugged for 10 minutes, battery low (both reported by a Shortcuts automation
// through the device function), or no heartbeat from the display page for 20 minutes.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import webpush from "npm:web-push@3.6.7";

const TZ = "Europe/Budapest";
const GRACE_MIN = 3; // let the display handle it first
const UNPLUGGED_MIN = 10, OFFLINE_MIN = 20;
const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
function local(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute, wd: WD[p.weekday], hm: `${p.hour}:${p.minute}` };
}
const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fmt = (t: string) => { const [h, m] = t.split(":").map(Number); return `${h}:${String(m).padStart(2, "0")}`; };

async function keyValue(name: string) {
  const { data } = await admin.from("server_keys").select("value").eq("name", name).maybeSingle();
  return data?.value as string | undefined;
}

async function push(alert: { id: string; title: string; time: string; kind: string }) {
  const { data: claimed } = await admin.from("alerts").update({ pushed: true })
    .eq("id", alert.id).eq("pushed", false).eq("ack", false).eq("resolved", false).select();
  if (!claimed?.length) return 0;
  const pub = await keyValue("vapid_public"), priv = await keyValue("vapid_private");
  if (!pub || !priv) return 0; // no phone has subscribed yet
  webpush.setVapidDetails(URL_, pub, priv);
  const { data: subs } = await admin.from("push_subs").select("endpoint,sub");
  const IPAD: Record<string, [string, string]> = {
    unplugged: ["Az iPad nincs töltőn", `${fmt(alert.time)} óta nincs töltőre dugva. Dugd vissza, különben lemerül.`],
    battery_low: ["Az iPad akkumulátora lemerülőben", `${fmt(alert.time)}-kor 20% alá esett, és nincs töltőn.`],
    offline: ["Az iPad nem jelentkezik", `${fmt(alert.time)} óta nem jelentkezik: lemerült, kikapcsolt, bezárták az oldalt, vagy nincs internet.`],
  };
  const payload = JSON.stringify(IPAD[alert.kind] ? { title: IPAD[alert.kind][0], body: IPAD[alert.kind][1], tag: alert.id } : {
    title: alert.kind === "meds" ? "Gyógyszer: nincs kipipálva" : alert.kind === "nomotion" ? "Nem volt mozgás" : "Nem volt mozgás, az emlékeztető kimaradt",
    body: alert.kind === "meds"
      ? `${alert.title}: ${fmt(alert.time)} óta még nincs kipipálva minden gyógyszer.`
      : `${alert.title}: a kijelző ${fmt(alert.time)} óta nem érzékelt mozgást.`,
    tag: alert.id,
  });
  let sent = 0;
  for (const s of subs ?? []) {
    try { await webpush.sendNotification(s.sub, payload, { TTL: 3600, urgency: "high" }); sent++; }
    catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subs").delete().eq("endpoint", s.endpoint);
      else console.error("push failed", code, (e as Error).message);
    }
  }
  return sent;
}

Deno.serve(async (req) => {
  const secret = await keyValue("watchdog_key");
  if (!secret || req.headers.get("x-watchdog-key") !== secret) return json({ error: "forbidden" }, 403);

  const now = new Date(), L = local(now);
  const results = [];

  // The iPad itself. Alert ids carry the event time, so each unplug / low / silence alerts once.
  const { data: st } = await admin.from("display_status").select("*").eq("id", "display").maybeSingle();
  const ipad = async (kind: string, since: string, minutes: number) => {
    if (now.getTime() - new Date(since).getTime() < minutes * 60000) return;
    const at = local(new Date(since));
    const id = `ipad_${kind}_${new Date(since).getTime()}`;
    const { data: ins } = await admin.from("alerts").upsert({
      id, date: at.date, task_id: "ipad", title: "iPad", time: at.hm, priority: "high", count: 0, at: now.toISOString(), kind,
    }, { onConflict: "id", ignoreDuplicates: true }).select();
    if (ins?.length) results.push({ ipad: kind, sent: await push({ id, title: "iPad", time: at.hm, kind }) });
  };
  if (st?.charging === false && st.power_at && !st.low_at) await ipad("unplugged", st.power_at, UNPLUGGED_MIN);
  if (st?.charging === false && st.low_at) await ipad("battery_low", st.low_at, 0);
  if (st?.seen_at) await ipad("offline", st.seen_at, OFFLINE_MIN);

  // Medicine alarm backup: shown today, medicines not all ticked, alert_min (+grace) passed, no alarm yet.
  const { data: medTasks } = await admin.from("tasks").select("*").eq("active", true);
  const withMeds = (medTasks ?? []).filter((t) => +(t.flow?.alert_min ?? 0) > 0 && (t.flow?.meds ?? []).length);
  if (withMeds.length) {
    const { data: openLogs } = await admin.from("logs").select("*").eq("date", L.date).eq("done", false).eq("meds_alerted", false).gt("count", 0)
      .in("task_id", withMeds.map((t) => t.id));
    for (const lg of openLogs ?? []) {
      const t = withMeds.find((x) => x.id === lg.task_id)!;
      const left = (t.flow.meds as string[]).map((_, i) => "g" + i).filter((i) => !(lg.ticked ?? []).includes(i));
      if (!left.length || now.getTime() - new Date(lg.first_at).getTime() < (+t.flow.alert_min + GRACE_MIN) * 60000) continue;
      const { data: claimed } = await admin.from("logs").update({ meds_alerted: true }).eq("id", lg.id).eq("meds_alerted", false).select();
      if (!claimed?.length) continue;
      const id = `${lg.id}_m`;
      await admin.from("alerts").upsert({
        id, date: L.date, task_id: t.id, title: t.title, time: t.time, priority: t.priority ?? "normal", count: lg.count, at: now.toISOString(), kind: "meds",
      }, { onConflict: "id", ignoreDuplicates: true });
      results.push({ task: t.id, meds: true, sent: await push({ id, title: t.title, time: t.time, kind: "meds" }) });
    }
  }

  const { data: tasks } = await admin.from("tasks").select("*").eq("active", true).in("trigger", ["nomotion", "motion"]);
  const due = (tasks ?? []).filter((t) =>
    t.until && (t.trigger === "nomotion" || t.fallback === "alert") &&
    (t.days ?? []).includes(L.wd) && L.min >= toMin(t.until) + GRACE_MIN);
  if (!due.length) return json({ checked: 0, results });

  const { data: logs } = await admin.from("logs").select("task_id").eq("date", L.date);
  const logged = new Set((logs ?? []).map((l) => l.task_id));
  const { data: m } = await admin.from("motion_days").select("*").eq("date", L.date).maybeSingle();
  const last = m?.last_at ? local(new Date(m.last_at)) : null;
  const seenOk = m?.seen_at && now.getTime() - new Date(m.seen_at).getTime() < 15 * 60000;

  for (const t of due) {
    if (logged.has(t.id)) continue;
    if (last && last.date === L.date && last.min >= toMin(t.time)) continue; // there was movement: the display handles it
    const id = `${L.date}_${t.id}`, iso = now.toISOString();
    const kind = t.trigger === "nomotion" ? "nomotion" : "motion_missed";
    const title = seenOk ? t.title : `${t.title} (a kijelző nem jelentkezik)`;
    await admin.from("logs").upsert({
      id, date: L.date, task_id: t.id, title: t.title, time: t.time, count: 0, first_at: iso, last_at: iso,
      done: false, alerted: true, outcome: "no_motion",
    }, { onConflict: "id", ignoreDuplicates: true });
    await admin.from("alerts").upsert({
      id, date: L.date, task_id: t.id, title, time: t.time, priority: t.priority ?? "normal", count: 0, at: iso, kind,
    }, { onConflict: "id", ignoreDuplicates: true });
    const { data: a } = await admin.from("alerts").select("id,title,time,kind").eq("id", id).maybeSingle();
    results.push({ task: t.id, sent: a ? await push(a) : 0 });
  }
  return json({ checked: due.length, results });
});
