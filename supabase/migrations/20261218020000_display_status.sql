-- The wall display's health: heartbeat from the page, charger and low-battery events from an iPad Shortcuts automation.
create table public.display_status(
  id text primary key default 'display',
  seen_at timestamptz,
  charging boolean,
  power_at timestamptz,
  low_at timestamptz
);
alter table public.display_status enable row level security;
create policy display_status_all on public.display_status for all to authenticated using (public.is_member()) with check (public.is_member());
alter publication supabase_realtime add table public.display_status;

alter table public.alerts drop constraint if exists alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check check (kind in ('reminder','nomotion','motion_missed','meds','unplugged','battery_low','offline'));

insert into public.server_keys(name, value) values ('device_key', encode(extensions.gen_random_bytes(18), 'hex')) on conflict (name) do nothing;

-- Family members can read the key to set up the iPad's Shortcuts automation.
create or replace function public.device_key() returns text
language sql stable security definer set search_path = public as $$
  select case when public.is_member() then (select value from public.server_keys where name = 'device_key') end;
$$;
revoke all on function public.device_key() from public, anon;
grant execute on function public.device_key() to authenticated;
