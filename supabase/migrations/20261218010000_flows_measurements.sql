-- Per-reminder screen flow: checklist (medicines + other items), measurement buttons, answer buttons, follow-up question, medicine alarm.
alter table public.tasks add column flow jsonb not null default '{}'::jsonb;
alter table public.tasks drop constraint if exists tasks_title_check;
alter table public.tasks add constraint tasks_title_check check (length(title) between 1 and 100);
-- Per-day progress: ticked items, flow phase (main / followup / answered), next time to show, medicine alarm sent.
alter table public.logs
  add column ticked text[] not null default '{}',
  add column phase text not null default 'main',
  add column next_at timestamptz,
  add column meds_alerted boolean not null default false;
alter table public.alerts drop constraint if exists alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check check (kind in ('reminder','nomotion','motion_missed','meds'));

create table public.measurements(
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  date date not null,
  kind text not null check (kind in ('glucose','bp')),
  v1 numeric, v2 numeric, v3 numeric,
  raw text not null default '',
  by text not null default ''
);
create index on public.measurements(at desc);
alter table public.measurements enable row level security;
create policy measurements_all on public.measurements for all to authenticated using (public.is_member()) with check (public.is_member());
alter publication supabase_realtime add table public.measurements;
