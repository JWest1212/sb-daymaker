-- Rebuild Wave 1, task 11 (N14): clear the September test leftovers.
--
-- RUN ONLY AFTER JIM CONFIRMS. This is the one statement in Wave 1 that
-- deletes rows, so it is kept apart from wave-1.sql (standing rule 3).
--
-- What it removes (checked against the live database on 2026-12-02):
--   1. One test flag, content_flags 5e36c637-121c-4ca4-bb71-2b067d6bdc65,
--      filed 2026-09-21 19:26 UTC.
--   2. The 31 share links created 2026-09-21 19:31 UTC to 2026-09-22 17:28 UTC,
--      which are every row in shared_states today. All were made while testing.
--
-- Safety: the whole thing runs in one transaction and stops without deleting
-- anything if the counts are not exactly what was checked (1 flag, 31 links).

begin;

do $$
declare
  n_flag  int;
  n_share int;
begin
  select count(*) into n_flag
    from public.content_flags
   where id = '5e36c637-121c-4ca4-bb71-2b067d6bdc65';

  select count(*) into n_share
    from public.shared_states
   where created_at >= '2026-09-21 00:00:00+00'
     and created_at <  '2026-09-23 00:00:00+00';

  if n_flag <> 1 or n_share <> 31 then
    raise exception 'Stopped, nothing deleted: expected 1 flag and 31 share links, found % and %', n_flag, n_share;
  end if;

  delete from public.content_flags
   where id = '5e36c637-121c-4ca4-bb71-2b067d6bdc65';

  delete from public.shared_states
   where created_at >= '2026-09-21 00:00:00+00'
     and created_at <  '2026-09-23 00:00:00+00';
end
$$;

commit;
