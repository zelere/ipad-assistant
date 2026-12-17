-- Server backup for "no movement" checks: every 5 minutes pg_cron calls the watchdog function,
-- authenticated with a random key that only the database and the function can read.
create extension if not exists pg_cron;
create extension if not exists pg_net;
insert into public.server_keys(name, value)
  values ('watchdog_key', encode(extensions.gen_random_bytes(24), 'hex'))
  on conflict (name) do nothing;
select cron.schedule('watchdog', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://qrtzgjpvhsrdpjuaqgyi.supabase.co/functions/v1/watchdog',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-watchdog-key', (select value from public.server_keys where name = 'watchdog_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000);
$job$);
