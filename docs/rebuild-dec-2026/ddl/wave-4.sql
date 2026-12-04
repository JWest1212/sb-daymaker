-- SB Daymaker rebuild · Wave 4 · Reliability and coverage (R1 to R4)
-- Paste this whole file once into Supabase: SQL Editor, New query, Run.
-- Run it AFTER the Wave 4 pull request is merged. No new tables or columns:
-- R1 to R4 need none. Two data fixes from R2, each with a count first.
-- Safe to run twice (the second run changes 0 rows).
--
-- The photo delete statements are in their own file,
-- wave-4-google-images-delete.sql, reviewed separately.

-- 1. Events outside the area (R2) ------------------------------------------
-- Published rows whose own venue or address names a town outside Santa
-- Barbara, Goleta, Montecito, Summerland and Carpinteria (Solvang, Los Olivos,
-- Ojai, Ventura, the Getty Center in Los Angeles...). From tonight the check
-- step drops these as 'out_of_area'; this archives the ones already live. A
-- street named for a town ("Laguna & Los Olivos St", by the Mission) is not
-- the town and stays.
select id, title, address, starts_at::date as day
from public.things
where status = 'published'
  and (coalesce(venue_name, '') || ' ' || coalesce(address, '')) ~*
      '\m(ojai|ventura|oxnard|santa ynez|solvang|lompoc|buellton|los olivos|los alamos|santa maria|getty center|los angeles)\M(?!\s+(st|street|ave|avenue|rd|road|dr|drive|blvd|way|ln|lane|pl|place)\M)'
order by starts_at nulls last;

update public.things
set status = 'archived', archived_at = now()
where status = 'published'
  and (coalesce(venue_name, '') || ' ' || coalesce(address, '')) ~*
      '\m(ojai|ventura|oxnard|santa ynez|solvang|lompoc|buellton|los olivos|los alamos|santa maria|getty center|los angeles)\M(?!\s+(st|street|ave|avenue|rd|road|dr|drive|blvd|way|ln|lane|pl|place)\M)';

-- 2. Two single-venue sources whose events were dropped for no address (R2) --
-- Both pages list only events at their own venue and state its address on
-- the site: Paseo Nuevo (29 drops this week) and the Carsey-Wolf Center's
-- Pollock Theater at UCSB (96 drops this week). The AI reader uses this
-- address only when a listing names neither an address nor a venue.
select key, venue_address from public.sources
where key in ('paseonuevosb.com', 'carseywolf.ucsb.edu');

update public.sources
set venue_address = '651 Paseo Nuevo, Santa Barbara, CA 93101'
where key = 'paseonuevosb.com' and venue_address is null;

update public.sources
set venue_address = 'Pollock Theater, UCSB, Santa Barbara, CA 93106'
where key = 'carseywolf.ucsb.edu' and venue_address is null;

-- 3. After ------------------------------------------------------------------
select
  (select count(*) from public.things
    where status = 'published'
      and (coalesce(venue_name, '') || ' ' || coalesce(address, '')) ~*
          '\m(ojai|ventura|oxnard|santa ynez|solvang|lompoc|buellton|los olivos|los alamos|santa maria|getty center|los angeles)\M(?!\s+(st|street|ave|avenue|rd|road|dr|drive|blvd|way|ln|lane|pl|place)\M)'
  ) as published_outside_the_area,
  (select string_agg(key || ' = ' || venue_address, '; ') from public.sources
    where key in ('paseonuevosb.com', 'carseywolf.ucsb.edu')) as source_addresses;
