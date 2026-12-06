-- Run once in Supabase SQL Editor (project: all-my-database), AFTER 045.
-- الخروجات: a new section of articles / notes that only the admin writes. The admin shares it like
-- القداس (036): a one-time 6-digit code (valid 15 minutes) typed in the same box as class codes
-- makes a colleague an outings member who can READ. A member can leave; an admin can remove anyone.
-- join_class now falls through class codes, then mass codes, then outings codes ({"outings": true}).

-- =====================================================================
-- 1) Tables
-- =====================================================================
create table if not exists khedma.outings (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  body       text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists khedma.outings_members (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now()
);

create table if not exists khedma.outings_invites (
  code       text primary key,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  used_by    uuid,
  used_at    timestamptz
);

alter table khedma.outings enable row level security;
alter table khedma.outings_members enable row level security;
alter table khedma.outings_invites enable row level security;
revoke all on khedma.outings_members, khedma.outings_invites from anon, authenticated;
grant select, insert, update, delete on khedma.outings to authenticated;

-- =====================================================================
-- 2) Who counts as an outings member: admins, and whoever joined with a code
-- =====================================================================
create or replace function khedma.is_outings_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select khedma.is_admin() or exists (select 1 from khedma.outings_members m where m.user_id = auth.uid())
$$;
revoke all on function khedma.is_outings_member() from public, anon;
grant execute on function khedma.is_outings_member() to authenticated;

-- Everyone in the section reads; only admins write.
drop policy if exists "outings members read" on khedma.outings;
create policy "outings members read" on khedma.outings for select to authenticated
  using (khedma.is_outings_member());
drop policy if exists "admins insert outings" on khedma.outings;
create policy "admins insert outings" on khedma.outings for insert to authenticated
  with check (khedma.is_admin());
drop policy if exists "admins update outings" on khedma.outings;
create policy "admins update outings" on khedma.outings for update to authenticated
  using (khedma.is_admin()) with check (khedma.is_admin());
drop policy if exists "admins delete outings" on khedma.outings;
create policy "admins delete outings" on khedma.outings for delete to authenticated
  using (khedma.is_admin());

-- =====================================================================
-- 3) Codes: make, join, leave, list, remove
-- =====================================================================
create or replace function khedma.create_outings_invite()
returns table (code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if not khedma.is_outings_member() then raise exception 'not a member of the outings section'; end if;
  delete from khedma.outings_invites i where i.expires_at < now() or i.used_at is not null;
  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from khedma.outings_invites i where i.code = v_code)
          and not exists (select 1 from khedma.class_invites c where c.code = v_code and c.used_at is null and c.expires_at > now())
          and not exists (select 1 from khedma.mass_invites m where m.code = v_code and m.used_at is null and m.expires_at > now());
  end loop;
  return query
    insert into khedma.outings_invites as i (code, created_by)
    values (v_code, auth.uid())
    returning i.code, i.expires_at;
end;
$$;

-- The mass generator (036) also avoids live outings codes now.
create or replace function khedma.create_mass_invite()
returns table (code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if not khedma.is_mass_member() then raise exception 'not a member of the mass section'; end if;
  delete from khedma.mass_invites i where i.expires_at < now() or i.used_at is not null;
  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from khedma.mass_invites i where i.code = v_code)
          and not exists (select 1 from khedma.class_invites c where c.code = v_code and c.used_at is null and c.expires_at > now())
          and not exists (select 1 from khedma.outings_invites o where o.code = v_code and o.used_at is null and o.expires_at > now());
  end loop;
  return query
    insert into khedma.mass_invites as i (code, created_by)
    values (v_code, auth.uid())
    returning i.code, i.expires_at;
end;
$$;

-- Returns {"joined": true} on success, or {"error": "invalid" | "too_many"}.
create or replace function khedma.join_outings(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invite khedma.outings_invites;
begin
  if not khedma.is_app_user() then raise exception 'not a Khedma account'; end if;
  if (select count(*) from khedma.join_failures f where f.user_id = auth.uid() and f.at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'too_many');
  end if;

  select * into v_invite from khedma.outings_invites i
  where i.code = trim(p_code) and i.used_at is null and i.expires_at > now()
  for update;

  if not found then
    insert into khedma.join_failures (user_id) values (auth.uid());
    return jsonb_build_object('error', 'invalid');
  end if;

  insert into khedma.outings_members (user_id) values (auth.uid()) on conflict do nothing;
  update khedma.outings_invites set used_by = auth.uid(), used_at = now() where code = v_invite.code;
  return jsonb_build_object('joined', true);
end;
$$;

-- One input for every kind of code: a class code first, then a mass code ({"mass": true}),
-- then an outings code ({"outings": true}).
create or replace function khedma.join_class(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invite khedma.class_invites;
begin
  if not khedma.is_app_user() then raise exception 'not a Khedma account'; end if;
  if (select count(*) from khedma.join_failures f where f.user_id = auth.uid() and f.at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'too_many');
  end if;

  select * into v_invite from khedma.class_invites i
  where i.code = trim(p_code) and i.used_at is null and i.expires_at > now()
  for update;

  if not found then
    if exists (select 1 from khedma.mass_invites m where m.code = trim(p_code) and m.used_at is null and m.expires_at > now()) then
      perform khedma.join_mass(p_code);
      return jsonb_build_object('mass', true);
    end if;
    if exists (select 1 from khedma.outings_invites o where o.code = trim(p_code) and o.used_at is null and o.expires_at > now()) then
      perform khedma.join_outings(p_code);
      return jsonb_build_object('outings', true);
    end if;
    insert into khedma.join_failures (user_id) values (auth.uid());
    return jsonb_build_object('error', 'invalid');
  end if;

  insert into khedma.class_members (class_id, user_id) values (v_invite.class_id, auth.uid())
  on conflict (class_id, user_id) do update set left_at = null;
  update khedma.class_invites set used_by = auth.uid(), used_at = now() where code = v_invite.code;
  return jsonb_build_object('class_id', v_invite.class_id);
end;
$$;

create or replace function khedma.leave_outings()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from khedma.outings_members where user_id = auth.uid()
$$;

-- Admin: who has outings access (besides admins).
create or replace function khedma.admin_list_outings_members()
returns table (user_id uuid, email text, display_name text, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not khedma.is_admin() then raise exception 'admins only'; end if;
  return query
    select m.user_id, u.email::text, p.display_name, m.joined_at
    from khedma.outings_members m
    join auth.users u on u.id = m.user_id
    left join khedma.profiles p on p.user_id = m.user_id
    order by m.joined_at;
end;
$$;

create or replace function khedma.remove_outings_member(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not khedma.is_admin() then raise exception 'admins only'; end if;
  delete from khedma.outings_members where user_id = p_user;
end;
$$;

revoke all on function khedma.create_outings_invite()          from public, anon;
revoke all on function khedma.create_mass_invite()             from public, anon;
revoke all on function khedma.join_outings(text)               from public, anon;
revoke all on function khedma.join_class(text)                 from public, anon;
revoke all on function khedma.leave_outings()                  from public, anon;
revoke all on function khedma.admin_list_outings_members()     from public, anon;
revoke all on function khedma.remove_outings_member(uuid)      from public, anon;
grant execute on function khedma.create_outings_invite()       to authenticated;
grant execute on function khedma.create_mass_invite()          to authenticated;
grant execute on function khedma.join_outings(text)            to authenticated;
grant execute on function khedma.join_class(text)              to authenticated;
grant execute on function khedma.leave_outings()               to authenticated;
grant execute on function khedma.admin_list_outings_members()  to authenticated;
grant execute on function khedma.remove_outings_member(uuid)   to authenticated;
