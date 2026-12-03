-- SB Daymaker rebuild · Wave 3 · Look and experience
-- Applied by Claude through the Supabase tools (Jim approved running wave SQL,
-- December 3, 2026). Safe to run twice.
-- Additive only: one new read-only function. Nothing is dropped, renamed or
-- changed, and no row is written.

-- 1. Venue pages (task 7, X12) -------------------------------------------------
-- Most events carry a street address and no venue link, so the site works out
-- the venue by rules (lib/venueResolve.ts). One of those rules needs to know
-- which sources read a single venue's own calendar (Island Brewing Company,
-- Draughtsmen Aleworks, Carr Winery and so on): the ones with a stated venue
-- address. The public key cannot read `sources` (no public policy, on
-- purpose), so this function hands out only those three facts, for active
-- sources that state a venue address: the calendar page's address, the venue's name and
-- its address. No notes, keys, counts or status.
create or replace function public.public_venue_sources()
returns table (url text, label text, venue_address text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.url, s.label, s.venue_address
  from public.sources s
  where s.venue_address is not null
    and s.status = 'active';
$$;

revoke all on function public.public_venue_sources() from public;
grant execute on function public.public_venue_sources() to anon, authenticated;
