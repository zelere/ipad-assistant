-- Trigger types for reminders: fixed time, on movement (with a fallback), or "no movement" check.
alter table public.tasks
  add column trigger text not null default 'time' check (trigger in ('time','motion','nomotion')),
  add column until text not null default '' check (until = '' or until ~ '^\d{2}:\d{2}$'),
  add column fallback text not null default 'none' check (fallback in ('none','show','alert'));

-- What happened to a day's task when no reminder was shown: motion_ok, no_motion, skipped.
alter table public.logs add column outcome text;
alter table public.alerts add column kind text not null default 'reminder' check (kind in ('reminder','nomotion','motion_missed'));

-- One row per day: movement seen by the display's camera, and the detector's heartbeat.
create table public.motion_days(
  date date primary key,
  first_at timestamptz,
  last_at timestamptz,
  seen_at timestamptz
);
alter table public.motion_days enable row level security;
create policy motion_all on public.motion_days for all to authenticated using (public.is_member()) with check (public.is_member());
alter publication supabase_realtime add table public.motion_days;
