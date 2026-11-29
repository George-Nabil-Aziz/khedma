-- Run once in Supabase SQL Editor (project: all-my-database), AFTER 043.
-- القداس → الخدمات: every group (عنوان) has a kind, and the kind decides:
--   * the colour of its title row (fixed: a group takes its kind's colour);
--   * whether its services are responses (المرد، المرد بالقبطى، اللينك) or things to hold / do;
--   * whether a service in it can have more than one line («الخدمة دى أكتر من واحد»).
-- The kinds are edited by the admins in الإعدادات → أنواع العناوين.
-- Safe to re-run: it never overwrites a kind that was edited, nor a group that already has a kind.

create table if not exists khedma.mass_group_kinds (
  key          text primary key,
  title        text not null check (length(trim(title)) > 0),
  color        text not null check (color ~ '^[0-9A-F]{6}$'),
  has_response boolean not null default true,  -- المرد بالقبطى + اللينك shown, the name is «المرد»
  has_many     boolean not null default true,  -- «الخدمة دى أكتر من واحد» shown
  position     int not null
);

alter table khedma.mass_group_kinds enable row level security;
revoke all on khedma.mass_group_kinds from anon;
grant select, insert, update, delete on khedma.mass_group_kinds to authenticated;
drop policy if exists "mass members use group kinds" on khedma.mass_group_kinds;
create policy "mass members use group kinds" on khedma.mass_group_kinds for all to authenticated
  using (khedma.is_mass_member()) with check (khedma.is_mass_member());

insert into khedma.mass_group_kinds (key, title, color, has_response, has_many, position) values
  ('hold',      'هنمسك ايه',      'E49EDD', false, true,  1),
  ('responses', 'مردات',          'FFFF00', true,  false, 2),
  ('readings',  'قراءات',         'FF9900', true,  true,  3),
  ('incense',   'تقديم الشورية',  '6D9EEB', false, true,  4)
on conflict (key) do nothing;

-- a group's kind (deleting a kind leaves its groups without one: they fall back to مردات)
alter table khedma.mass_service_groups add column if not exists kind text
  references khedma.mass_group_kinds (key) on delete set null;

update khedma.mass_service_groups set kind = case
  when key in ('hold_lamb', 'hold_readers') then 'hold'
  when key = 'readings' then 'readings'
  when key = 'incense' then 'incense'
  else 'responses'
end
where kind is null;
