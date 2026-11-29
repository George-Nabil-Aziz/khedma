-- Run once in Supabase SQL Editor (project: all-my-database), AFTER 045.
-- القداس → الخدمات: «الكاثوليكوز» is spelled «الكاثوليكون». Safe to re-run.

update khedma.mass_services set name = replace(name, 'الكاثوليكوز', 'الكاثوليكون') where name like '%الكاثوليكوز%';
