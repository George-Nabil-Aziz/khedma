-- Run once in Supabase SQL Editor (project: all-my-database), AFTER 040.
-- القداس → الخدمات: a link per service (the response on YouTube, or any link) to open or send.
-- Safe to re-run.

alter table khedma.mass_services add column if not exists link text;
