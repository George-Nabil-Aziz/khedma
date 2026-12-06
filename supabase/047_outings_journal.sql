-- Run once in Supabase SQL Editor (project: all-my-database), AFTER 046.
-- الخروجات becomes a journal of car outings: periods (e.g. "Matrix Car 1"), one row per day with its
-- label, lines and expenses, and tags (people / places) used to search and count. Same access as 046:
-- admins and outings members read, only admins write. The old articles table (khedma.outings) is
-- dropped only if it is empty; otherwise it stays untouched and the app stops using it.

-- =====================================================================
-- 1) Tables
-- =====================================================================
create table if not exists khedma.outing_periods (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists khedma.outing_days (
  id         uuid primary key default gen_random_uuid(),
  period_id  uuid references khedma.outing_periods (id) on delete set null,
  day        date not null unique,
  label      text not null default '',
  lines      text[] not null default '{}',
  -- [{ "amount": 50, "note": "..." }]
  expenses   jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists outing_days_period_idx on khedma.outing_days (period_id);

create table if not exists khedma.outing_tags (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('person', 'place')),
  name       text not null,
  aliases    text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (kind, name)
);

alter table khedma.outing_periods enable row level security;
alter table khedma.outing_days enable row level security;
alter table khedma.outing_tags enable row level security;
grant select, insert, update, delete on khedma.outing_periods, khedma.outing_days, khedma.outing_tags to authenticated;

-- =====================================================================
-- 2) Everyone in the section reads; only admins write
-- =====================================================================
drop policy if exists "outings members read" on khedma.outing_periods;
create policy "outings members read" on khedma.outing_periods for select to authenticated
  using (khedma.is_outings_member());
drop policy if exists "admins insert outing_periods" on khedma.outing_periods;
create policy "admins insert outing_periods" on khedma.outing_periods for insert to authenticated
  with check (khedma.is_admin());
drop policy if exists "admins update outing_periods" on khedma.outing_periods;
create policy "admins update outing_periods" on khedma.outing_periods for update to authenticated
  using (khedma.is_admin()) with check (khedma.is_admin());
drop policy if exists "admins delete outing_periods" on khedma.outing_periods;
create policy "admins delete outing_periods" on khedma.outing_periods for delete to authenticated
  using (khedma.is_admin());

drop policy if exists "outings members read" on khedma.outing_days;
create policy "outings members read" on khedma.outing_days for select to authenticated
  using (khedma.is_outings_member());
drop policy if exists "admins insert outing_days" on khedma.outing_days;
create policy "admins insert outing_days" on khedma.outing_days for insert to authenticated
  with check (khedma.is_admin());
drop policy if exists "admins update outing_days" on khedma.outing_days;
create policy "admins update outing_days" on khedma.outing_days for update to authenticated
  using (khedma.is_admin()) with check (khedma.is_admin());
drop policy if exists "admins delete outing_days" on khedma.outing_days;
create policy "admins delete outing_days" on khedma.outing_days for delete to authenticated
  using (khedma.is_admin());

drop policy if exists "outings members read" on khedma.outing_tags;
create policy "outings members read" on khedma.outing_tags for select to authenticated
  using (khedma.is_outings_member());
drop policy if exists "admins insert outing_tags" on khedma.outing_tags;
create policy "admins insert outing_tags" on khedma.outing_tags for insert to authenticated
  with check (khedma.is_admin());
drop policy if exists "admins update outing_tags" on khedma.outing_tags;
create policy "admins update outing_tags" on khedma.outing_tags for update to authenticated
  using (khedma.is_admin()) with check (khedma.is_admin());
drop policy if exists "admins delete outing_tags" on khedma.outing_tags;
create policy "admins delete outing_tags" on khedma.outing_tags for delete to authenticated
  using (khedma.is_admin());

-- =====================================================================
-- 3) The old articles table: dropped only when empty
-- =====================================================================
do $$
begin
  if to_regclass('khedma.outings') is not null and not exists (select 1 from khedma.outings) then
    drop table khedma.outings;
  end if;
end $$;
