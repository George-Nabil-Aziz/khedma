-- Run once in Supabase SQL Editor (project: all-my-database), AFTER 044.
-- القداس → الخدمات:
--   * «مرد طويل»: a response can be marked long; القداسات then shows it with a red dashed border.
--   * the kind «تقديم الشورية» is called «الشورية» (a group's title is «النوع: الاسم»).
-- Safe to re-run: the kind is renamed only if it still has its first name.

alter table khedma.mass_services add column if not exists long_response boolean not null default false;

update khedma.mass_group_kinds set title = 'الشورية' where key = 'incense' and title = 'تقديم الشورية';
