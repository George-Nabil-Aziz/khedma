-- Run once in Supabase SQL Editor (project: all-my-database), AFTER 042.
-- القداس → الخدمات: the words of each response (Coptic in Arabic letters, a line or two).
-- Safe to re-run.

alter table khedma.mass_services add column if not exists response text;
