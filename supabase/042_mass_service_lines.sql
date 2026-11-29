-- Run once in Supabase SQL Editor (project: all-my-database), AFTER 041.
-- القداس → الخدمات: a service can have more than two lines (up to 10), each a servant + a child,
-- e.g. «اوشية الانجيل» with three. Safe to re-run.

alter table khedma.mass_services drop constraint if exists mass_services_slots_check;
alter table khedma.mass_services add constraint mass_services_slots_check check (slots between 1 and 10);

alter table khedma.mass_assignments drop constraint if exists mass_assignments_slot_check;
alter table khedma.mass_assignments add constraint mass_assignments_slot_check check (slot between 1 and 10);
