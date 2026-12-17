create table public.members(
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.members where email = lower(coalesce(auth.jwt()->>'email','')));
$$;

-- The very first person to sign in becomes a member, while the list is empty.
create or replace function public.claim_first_member() returns boolean
language plpgsql security definer set search_path = public as $$
declare e text := lower(coalesce(auth.jwt()->>'email',''));
begin
  if e = '' then return false; end if;
  lock table public.members in exclusive mode;
  if not exists(select 1 from public.members) then
    insert into public.members(email) values (e);
  end if;
  return exists(select 1 from public.members where email = e);
end $$;

revoke all on function public.is_member() from public, anon;
revoke all on function public.claim_first_member() from public, anon;
grant execute on function public.is_member() to authenticated;
grant execute on function public.claim_first_member() to authenticated;

create table public.tasks(
  id text primary key,
  title text not null check (length(title) between 1 and 80),
  time text not null check (time ~ '^\d{2}:\d{2}$'),
  note text not null default '' check (length(note) <= 140),
  days int[] not null default '{0,1,2,3,4,5,6}',
  repeat_min int not null default 10 check (repeat_min between 1 and 240),
  lim int not null default 3 check (lim between 1 and 10),
  priority text not null default 'normal' check (priority in ('high','normal','low')),
  alert_family boolean not null default true,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.programs(
  id uuid primary key default gen_random_uuid(),
  date date not null,
  time text not null default '' check (time = '' or time ~ '^\d{2}:\d{2}$'),
  title text not null check (length(title) between 1 and 80),
  note text not null default '' check (length(note) <= 140)
);
create index on public.programs(date);

create table public.logs(
  id text primary key,
  date date not null,
  task_id text not null,
  title text,
  time text,
  count int not null default 0,
  first_at timestamptz,
  last_at timestamptz,
  done boolean not null default false,
  done_at timestamptz,
  done_by text,
  alerted boolean not null default false
);
create index on public.logs(date);

create table public.alerts(
  id text primary key,
  date date not null,
  task_id text not null,
  title text,
  time text,
  priority text,
  count int,
  at timestamptz not null default now(),
  ack boolean not null default false,
  ack_by text,
  ack_at timestamptz,
  resolved boolean not null default false,
  resolved_at timestamptz,
  resolved_by text,
  pushed boolean not null default false
);
create index on public.alerts(at desc);

create table public.push_subs(
  endpoint text primary key,
  sub jsonb not null,
  email text not null,
  created_at timestamptz not null default now()
);

-- Web push keys: generated and read only by the server function.
create table public.server_keys(
  name text primary key,
  value text not null
);

alter table public.members enable row level security;
alter table public.tasks enable row level security;
alter table public.programs enable row level security;
alter table public.logs enable row level security;
alter table public.alerts enable row level security;
alter table public.push_subs enable row level security;
alter table public.server_keys enable row level security;

create policy members_all on public.members for all to authenticated using (public.is_member()) with check (public.is_member());
create policy tasks_all on public.tasks for all to authenticated using (public.is_member()) with check (public.is_member());
create policy programs_all on public.programs for all to authenticated using (public.is_member()) with check (public.is_member());
create policy logs_all on public.logs for all to authenticated using (public.is_member()) with check (public.is_member());
create policy alerts_all on public.alerts for all to authenticated using (public.is_member()) with check (public.is_member());
create policy push_own on public.push_subs for all to authenticated
  using (public.is_member() and email = lower(auth.jwt()->>'email'))
  with check (public.is_member() and email = lower(auth.jwt()->>'email'));

alter publication supabase_realtime add table public.tasks, public.programs, public.logs, public.alerts, public.members;
