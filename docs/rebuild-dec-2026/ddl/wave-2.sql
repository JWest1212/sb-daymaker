-- SB Daymaker rebuild · Wave 2 · Funnel
-- Paste this whole file once into Supabase: SQL Editor, New query, Run.
-- Run it BEFORE the Wave 2 pull request is merged.
-- Additive only: new columns, two small new tables, one function made safer,
-- and new rows in `sources`. Nothing is dropped or renamed. Safe to run twice.

-- 1. Date-only events and verification (tasks 1 and 2) -----------------------
-- all_day: the page stated a date and no clock time. starts_at holds midnight
-- of the first day and ends_at 23:59 of the last day, so a range ("Sat to Sun")
-- needs no extra column. verify_method: how tonight's check confirmed the date
-- ('code', 'second_check', or 'source' for a trusted feed).
alter table public.things add column if not exists all_day boolean not null default false;
alter table public.things add column if not exists verify_method text;

-- 2. Quality score (task 8) ---------------------------------------------------
-- 0 to 1, recomputed every night. Orders events inside a day. editorial_weight
-- stays as an optional override on top.
alter table public.things add column if not exists quality_score numeric;

-- 3. The funnel per source and night (task 12) --------------------------------
-- Drop reasons stay free text in ingest_drops.reason (no enum to extend):
-- unverified, past_date, long_run, not_trusted, unverifiable_submission join
-- the existing ones.
alter table public.source_runs add column if not exists verified        integer not null default 0;
alter table public.source_runs add column if not exists second_checked  integer not null default 0;
alter table public.source_runs add column if not exists second_passed   integer not null default 0;
alter table public.source_runs add column if not exists duplicate_count integer not null default 0;
alter table public.source_runs add column if not exists new_count       integer not null default 0;
alter table public.source_runs add column if not exists published_count integer not null default 0;
alter table public.source_runs add column if not exists drop_reasons    jsonb   not null default '{}'::jsonb;

-- 4. The D8 week, one row per night, for the seven-night report --------------
create table if not exists public.nightly_metrics (
  night                  date        primary key,
  weekly_events          integer     not null,
  outside_downtown_share numeric     not null,
  library_city_share     numeric     not null,
  payload                jsonb       not null default '{}'::jsonb,
  created_at             timestamptz not null default now()
);
alter table public.nightly_metrics enable row level security;

-- 5. Restore links (task A) ---------------------------------------------------
-- Every request now makes a NEW snapshot under a new token and never updates
-- an earlier one, so a request naming someone else's address can neither
-- overwrite their list nor get their token back. The link is emailed to the
-- address; the response no longer carries the token when an email was sent.
create or replace function public.create_save_restore(p_email citext, p_payload jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text;
begin
  if p_email is null or length(trim(p_email::text)) = 0 then
    raise exception 'email required';
  end if;
  v_token := replace(gen_random_uuid()::text, '-', '');
  insert into shared_states (token, kind, payload, email)
  values (v_token, 'save_restore', coalesce(p_payload, '{}'::jsonb), p_email);
  return v_token;
end;
$$;

-- 6. Eventbrite moves to the AI reader (task 5) -------------------------------
-- The old Eventbrite reader has found nothing for weeks. It stops; its public
-- listing pages are read by the AI reader instead (rows in section 7).
update public.sources
   set status = 'retired',
       lane = 'generic',
       notes = coalesce(notes || ' ', '') || 'Rebuild Wave 2: retired. Eventbrite is now read from its public listing pages by the AI reader (keys eventbrite.com#...).',
       updated_at = now()
 where key = 'eventbrite' and status <> 'retired';

-- 7. New sites for the AI reader (tasks 3, 4, 5, 6) ---------------------------
-- 54 pages that answered a probe with upcoming dates (venues, the Granada's
-- resident companies, community and district calendars, Eventbrite's Santa
-- Barbara listing pages), plus the Independent's calendar for each of the next
-- six days. Busy calendars are read nightly, the rest
-- weekly, and an unchanged page is skipped, which keeps the AI spend to a few
-- dollars a month. Any row can be paused from the cockpit.
insert into public.sources (key, label, url, lane, parse_method, authority, category_hints, neighborhood_hint, crawl_frequency, venue_address, status, notes)
values
  ('independent.com#p2', 'Santa Barbara Independent Events Calendar, page 2 (AI reader)', 'https://www.independent.com/events/page/2/', 'generic', 'ai', 0.70, array['community_gathering','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). Server-rendered WordPress list, 8 events per page, sorted by start time, so page 2 is only the next slice of TODAY''s events (all one day). Each card has date, time and city. Also accepts ?event_date=Friday%20Dec%2011%2C%202026 to jump to a given day (verified), which would widen coverage far more than pages 2-3 if the reader could build that URL nightly.'),
  ('independent.com#p3', 'Santa Barbara Independent Events Calendar, page 3 (AI reader)', 'https://www.independent.com/events/page/3/', 'generic', 'ai', 0.70, array['community_gathering','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). Same template as page 2; third slice of today''s events (8 cards). Site was showing Wed Dec 02 as ''today'' at probe time (its own cache lag). See p2 note on ?event_date=.'),
  ('downtownsb.org', 'Downtown Santa Barbara Event Calendar (AI reader)', 'https://downtownsb.org/calendar', 'generic', 'ai', 0.66, array['community_gathering','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). Replacement for the hand-built Downtown SB reader that returns 0. Server-rendered, about 60 events with venue and time in the first screen. Dates are written day-first (''Thu 3 Dec''), so the probe''s date counter undercounts (it matched 15 other mentions); the text is clean. /events (the home ''What''s Happening'' block) shows only 3 events.'),
  ('allevents.in', 'AllEvents Santa Barbara (AI reader)', 'https://allevents.in/santa-barbara', 'generic', 'ai', 0.39, array['community_gathering','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). Third-party aggregator; dates written ''Fri, 18 Dec''. Mostly duplicates venue listings already read elsewhere, useful as a catch-all. allevents.in/goleta and /carpinteria returned no dated events.'),
  ('urbanwinetrailsb.com', 'Santa Barbara Urban Wine Trail Events (AI reader)', 'https://urbanwinetrailsb.com/events/month/', 'generic', 'ai', 0.70, array['food_drink_event','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). The Events Calendar month view covering member tasting rooms (CrossHatch, Carr, Funk Zone rooms). Use /month/, not /events/: the list view keeps descriptions but drops titles and times (they sit in <header> elements the reducer strips). Month view shows the current month only; includes recurring happy hours. Some Carr Winery events duplicate the existing carrwinery.com reader.'),
  ('sbblues.org', 'Santa Barbara Blues Society Calendar (AI reader)', 'https://sbblues.org/events/', 'generic', 'ai', 0.70, array['live_music']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Month grid of blues gigs across town (The Grape, Red Piano, Corks n'' Crowns, Uptown Lounge, Cold Spring Tavern), each with time and venue in the title. Current month only.'),
  ('eventbrite.com#sb-all', 'Eventbrite Santa Barbara, all events (AI reader)', 'https://www.eventbrite.com/d/ca--santa-barbara/all-events/', 'generic', 'ai', 0.40, array['community_gathering','arts_theater']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). Readable server-rendered text: ''Title / Sat, Dec 12, 2:00 PM / City · Venue''. Each card prints twice (save/share labels). The whole page (about 11k chars) fits in the reader''s 20k-char window. Mixes in Ojai and Ventura events; the reader should drop out-of-area cities.'),
  ('eventbrite.com#sb-all-p2', 'Eventbrite Santa Barbara, all events page 2 (AI reader)', 'https://www.eventbrite.com/d/ca--santa-barbara/all-events/?page=2', 'generic', 'ai', 0.40, array['community_gathering','arts_theater']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). Second page of the same listing; distinct events from page 1. Same duplicate-card and out-of-area caveats.'),
  ('eventbrite.com#sb-next-week', 'Eventbrite Santa Barbara, next week (AI reader)', 'https://www.eventbrite.com/d/ca--santa-barbara/events--next-week/', 'generic', 'ai', 0.40, array['community_gathering','arts_theater']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). Date-filtered variant; gives a forward-looking slice the default sort misses. The ''this weekend'' variant prints relative dates (''Saturday at 10:00 AM'') and was rejected.'),
  ('eventbrite.com#sb-arts', 'Eventbrite Santa Barbara, performing and visual arts (AI reader)', 'https://www.eventbrite.com/d/ca--santa-barbara/performing-and-visual-arts--events/', 'generic', 'ai', 0.40, array['arts_theater']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Full listing layout (unlike food-and-drink, community and holiday category pages, which only show a small ''most popular'' strip). Overlaps the all-events pages.'),
  ('eventbrite.com#goleta', 'Eventbrite Goleta, all events (AI reader)', 'https://www.eventbrite.com/d/ca--goleta/all-events/', 'generic', 'ai', 0.40, array['community_gathering','arts_theater']::text[], 'goleta'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Overlaps the Santa Barbara page but surfaces Goleta-only items (e.g. Maker House workshops, improv at La Paz Hall). The Carpinteria variant was nearly identical to the SB page and was not added.'),
  ('thesymphony.org', 'Santa Barbara Symphony (AI reader)', 'https://thesymphony.org/concerts-events/orchestra-concerts/', 'generic', 'ai', 0.70, array['live_music','arts_theater']::text[], 'downtown'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Granada resident. Full 2026/27 season with day, date and time per concert (NYE Dec 31, The Planets Jan 23-24, Hollywood Valentine Feb 13-14, into May). Venue is not written on this page; concerts are at The Granada Theatre (1214 State St), but address left null because the page itself does not say so.'),
  ('camasb.org', 'CAMA, Community Arts Music Association (AI reader)', 'https://www.camasb.org/', 'generic', 'ai', 0.70, array['live_music']::text[], 'downtown'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Homepage ''Coming up in CAMA''s 2026-2027 season'' block with dates, times and venue (Granada International Series, Lobero Masterseries). Detail pages are a separate JS app (run.app), not readable.'),
  ('statestreetballet.com', 'State Street Ballet, The Nutcracker (AI reader)', 'https://statestreetballet.com/the-nutcracker-2026', 'generic', 'ai', 0.70, array['arts_theater']::text[], 'downtown'::neighborhood, 'weekly', '1214 State St, Santa Barbara, CA 93101', 'active', 'Rebuild Wave 2 (D1). Granada resident. Only page with showtimes (Dec 18 6pm, Dec 19 2pm and 7:30pm, Dec 20 2pm, at the Granada). The season page /performances-and-events lists date ranges with no times (Little Mermaid Mar 6-7, Brahms & Balanchine May 22-23) and missed the threshold. Swap this URL for the next production page after Dec 20 (stale after that).'),
  ('luketheatre.org', 'Marjorie Luke Theatre (AI reader)', 'https://luketheatre.org/events/month/', 'generic', 'ai', 0.70, array['arts_theater','live_music']::text[], 'downtown'::neighborhood, 'nightly', '721 E. Cota Street, Santa Barbara, CA 93103', 'active', 'Rebuild Wave 2 (D1). The Events Calendar month view (titles plus ''December 5 @ 3:00 pm''). The /events/ list view loses titles and times to the header strip; homepage shows bare dates only. 13 upcoming events Dec to May (school Nutcrackers, Doublewide Kings, Viva el Arte). Month view is current month only.'),
  ('moxi.org', 'MOXI, The Wolf Museum of Exploration + Innovation (AI reader)', 'https://moxi.org/events/', 'generic', 'ai', 0.70, array['community_gathering','culture_spot']::text[], 'waterfront'::neighborhood, 'weekly', '125 State St, Santa Barbara, CA 93101', 'active', 'Rebuild Wave 2 (D1). Daily calendar with date and time per item. Heavy on repeating daily items (Seaside Sock Skating), so one page covers only about a week.'),
  ('sbthp.org', 'Santa Barbara Trust for Historic Preservation, El Presidio (AI reader)', 'https://www.sbthp.org/events', 'generic', 'ai', 0.70, array['community_gathering','culture_spot']::text[], 'downtown'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Squarespace event list: Mujeres Makers Market, Presidio Holiday Stroll, Las Posadas, Farmer and the Flea, each with time. Upcoming first, then past events. Events split between El Presidio and Casa de la Guerra, so no single address.'),
  ('sbmusicclub.org', 'Santa Barbara Music Club (AI reader)', 'https://www.sbmusicclub.org/', 'generic', 'ai', 0.70, array['live_music']::text[], 'downtown'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Free classical concert series; homepage lists the season with date and time (Dec 12 3pm, Jan 9, Feb 13, Mar 13, Apr 10). Venue not on the listing.'),
  ('lotusland.org', 'Ganna Walska Lotusland (AI reader)', 'https://www.lotusland.org/calendar/', 'generic', 'ai', 0.70, array['sports_outdoors_event','culture_spot']::text[], 'montecito'::neighborhood, 'weekly', '695 Ashley Rd, Santa Barbara, CA 93108', 'active', 'Rebuild Wave 2 (D1). Events Calendar photo view: 5 upcoming with times (Dec 5, Dec 12, Jan 23, 27, 30). Several are members-only events (label says so). /events/list/ is 404.'),
  ('godmothers.com', 'Godmothers Bookstore (AI reader)', 'https://godmothers.com/pages/calendar', 'generic', 'ai', 0.70, array['arts_theater','community_gathering']::text[], 'montecito'::neighborhood, 'weekly', '2280 Lillie Ave, Summerland, CA 93067', 'active', 'Rebuild Wave 2 (D1). Shopify page listing author talks, book clubs and storytime Dec through Apr with weekday, date and time. A few events happen off-site (e.g. Botanic Garden, Rosewood Miramar partnership), so the reader should keep the page''s own venue when one is named. /collections/upcoming-events also qualifies (22 dates, no times).'),
  ('casadelherrero.com', 'Casa del Herrero (AI reader)', 'https://www.casadelherrero.com/event-calendar', 'generic', 'ai', 0.70, array['community_gathering','culture_spot']::text[], 'montecito'::neighborhood, 'weekly', '1387 E. Valley Road, Santa Barbara, CA 93108', 'active', 'Rebuild Wave 2 (D1). Squarespace list: upcoming (Annual Holiday Gathering Dec 12, 3:30 to 6pm) then past events. Few events per month.'),
  ('cecsb.org', 'Community Environmental Council (AI reader)', 'https://cecsb.org/events', 'generic', 'ai', 0.70, array['community_gathering','sports_outdoors_event']::text[], 'downtown'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Squarespace list of free climate talks and workshops, most at CEC''s Environmental Hub (1219 State St) but some elsewhere (Climate Fridays), so no fixed address. Long descriptions; the page runs past the reader''s 20k-char window, so the last few listings are cut off.'),
  ('theredpiano.com', 'The Red Piano (AI reader)', 'https://theredpiano.com/schedule', 'generic', 'ai', 0.70, array['live_music']::text[], 'downtown'::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). Weekly lineup by weekday (no dates) plus a dated ''Church on Monday'' blues series (Dec 7, 13, 14, 21, 28, Jan 18) at 7:30pm. Bar is at 519 State St; address left null because the Dec 13 special (''Christmas at The Oasis'') may be off-site.'),
  ('brassbearbrewing.com', 'Brass Bear Brewing and Bistro (AI reader)', 'https://brassbearbrewing.com/events', 'generic', 'ai', 0.70, array['food_drink_event']::text[], 'funk_zone'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Squarespace list: holiday markets, Christmas buffet, brunch, with times; also shows older 2025-2026 items. Two locations (28 Anacapa St and 3302 McCaw Ave), so no single address.'),
  ('corktreecellars.com', 'Corktree Cellars Wine Bar & Bistro (AI reader)', 'https://www.corktreecellars.com/calendar', 'generic', 'ai', 0.70, array['live_music','food_drink_event']::text[], 'carpinteria'::neighborhood, 'weekly', '910 Linden Avenue, Carpinteria, CA 93013', 'active', 'Rebuild Wave 2 (D1). Squarespace calendar of live music (Weekend Vibes, Corktree Sessions, open mic, jazz Sundays) with date and time, 2 to 3 shows a week.'),
  ('quireofvoyces.org', 'Quire of Voyces (AI reader)', 'https://www.quireofvoyces.org/concerts', 'generic', 'ai', 0.70, array['live_music']::text[], 'riviera'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Small: two concert weekends per season (Mysteries of Christmas Dec 19-20 3pm; spring May 15-16) at St. Anthony''s Chapel, 2300 Garden St. Address left null as it is a touring ensemble.'),
  ('elingspark.org', 'Elings Park (AI reader)', 'https://elingspark.org/events-tickets/', 'generic', 'ai', 0.70, array['sports_outdoors_event','community_gathering']::text[], 'mesa'::neighborhood, 'weekly', '1298 Las Positas Road, Santa Barbara, CA 93105', 'active', 'Rebuild Wave 2 (D1). Short list (2 upcoming: mountain biking with Botanic Garden, tree planting, Dec 12) with times and meeting spot inside the park.'),
  ('sbchoral.org', 'Santa Barbara Choral Society (AI reader)', 'https://www.sbchoral.org/concerts', 'generic', 'ai', 0.70, array['live_music']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Season page: Holiday Concert Dec 5-6 at Trinity Lutheran, Feb 21, spring. Followed by a long past-events block. Times are on detail pages, not always on the listing.'),
  ('validationale.com', 'Validation Ale (AI reader)', 'https://www.validationale.com/events', 'generic', 'ai', 0.70, array['live_music']::text[], 'funk_zone'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Framer site; text is readable but date and time run together (''Dec 46:30 PM'' = Dec 4, 6:30 PM), so the AI must split them. Shows Dec to Feb live music at HQ Funk Zone. Two locations (102 E. Yanonali St and 2840 De La Vina St), so no single address.'),
  ('trinitysb.org', 'Trinity Episcopal Church, Trinity Backstage (AI reader)', 'https://www.trinitysb.org/upcomingevents', 'generic', 'ai', 0.70, array['live_music','community_gathering']::text[], 'downtown'::neighborhood, 'weekly', '1500 State Street, Santa Barbara, CA 93101', 'active', 'Rebuild Wave 2 (D1). Squarespace list with time per event: Trinity Backstage concerts, holiday events, plus worship series (the reader should skip services).'),
  ('artandsoulsb.com', 'Art & Soul Gallery (AI reader)', 'https://artandsoulsb.com/pages/happenings', 'generic', 'ai', 0.70, array['arts_theater']::text[], 'downtown'::neighborhood, 'weekly', '1323 State Street, Santa Barbara, CA 93101', 'active', 'Rebuild Wave 2 (D1). Gallery happenings: 1st Thursday Artwalk receptions, artist talks, with date and time. Long descriptions, few events.'),
  ('sbmasterchorale.org', 'Santa Barbara Master Chorale (AI reader)', 'https://www.sbmasterchorale.org/current-season', 'generic', 'ai', 0.70, array['live_music']::text[], 'downtown'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Tiny page: A Classic Christmas, Dec 13 and 14 at 7pm, Trinity Evangelical Lutheran Church; spring concert TBD.'),
  ('tickettailor.com#thealcazar', 'The Alcazar Theatre (AI reader)', 'https://www.tickettailor.com/events/thealcazar', 'generic', 'ai', 0.70, array['arts_theater','live_music']::text[], 'carpinteria'::neighborhood, 'weekly', '4916 Carpinteria Ave, Carpinteria, CA 93013', 'active', 'Rebuild Wave 2 (D1). thealcazar.org is a JS shell (1 char of text); its Tickettailor box office is server-rendered with title, date and time for films, comedy, concerts and plays through March. Multi-date shows (A Christmas Carol) show ''Multiple dates and times'' only.'),
  ('santabarbarafestivalballet.com', 'Santa Barbara Festival Ballet (AI reader)', 'https://santabarbarafestivalballet.com/', 'generic', 'ai', 0.70, array['arts_theater']::text[], 'downtown'::neighborhood, 'weekly', '1317 State St, Santa Barbara, CA 93101', 'active', 'Rebuild Wave 2 (D1). Single production: The Nutcracker at the Arlington Theatre, Dec 12 2:30 and 7pm, Dec 13 2:30pm. Address is the Arlington''s (all listed shows are there). Goes quiet after mid-December.'),
  ('carseywolf.ucsb.edu', 'Carsey-Wolf Center, Pollock Theater (AI reader)', 'https://www.carseywolf.ucsb.edu/events/all-events/', 'generic', 'ai', 0.70, array['arts_theater']::text[], 'goleta'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). UCSB Pollock Theater film screenings and talks, newest first: Feb 2, Jan 21, Jan 9, Dec 3, then past events. Listing shows dates only, no clock times (times are on detail pages), so the gate may drop events that lack a time. The page is about 52k chars, so the reader''s 20k-char window covers only the newest part of the list.'),
  ('paseonuevosb.com', 'Paseo Nuevo (AI reader)', 'https://www.paseonuevosb.com/events', 'generic', 'ai', 0.70, array['community_gathering','festival_fair']::text[], 'downtown'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Squarespace list of mall events (Snow Shows Fri-Sun, Selfies with Santa, Paint at Paseo, Kids Club) with times and court location. Address not printed on the site, so left null.'),
  ('sbifftheatres.com', 'SBIFF Riviera Theatre & Film Center (AI reader)', 'https://sbifftheatres.com/', 'generic', 'ai', 0.70, array['arts_theater']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). SBIFF''s year-round cinemas. Homepage lists each film with date ranges and daily showtimes at the Riviera (2044 Alameda Padre Serra) or the Film Center (916 State St). These are movie showtimes, high volume, and the reader may want to keep only special screenings and Q&As. Festival program pages on sbiff.org (free films, seminars) still show the Feb 2026 festival until the 2027 lineup posts.'),
  ('sbimprov.com', 'Santa Barbara Improv (AI reader)', 'https://www.sbimprov.com/shows', 'generic', 'ai', 0.70, array['arts_theater']::text[], 'downtown'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Squarespace page listing each monthly improv series with its full-year date list (Dec 5, 11, 12 and 19, 2026 still upcoming), 8:00 pm, $10. Shows are at Unitarian La Paz Hall (formerly Jefferson Hall), but the page gives both 1525 and 1535 Santa Barbara Street, so no fixed address is set. 2027 dates were not posted yet.'),
  ('eventbrite.com#sb-comedy', 'Eventbrite Santa Barbara, comedy (AI reader)', 'https://www.eventbrite.com/d/ca--santa-barbara/comedy/', 'generic', 'ai', 0.40, array['arts_theater']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Keyword search page, server-rendered like the other Eventbrite pages (title / date and time / city and venue). Has SB Improv, Java Station and other local shows, but also Simi Valley and Oxnard; the reader should drop out-of-area cities.'),
  ('eventbrite.com#sb-live-music', 'Eventbrite Santa Barbara, live music (AI reader)', 'https://www.eventbrite.com/d/ca--santa-barbara/live-music/', 'generic', 'ai', 0.40, array['live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). Keyword search page with readable cards (title, date and time, venue). Overlaps the all-events page but surfaces more bar and winery gigs. Includes some Ventura and Ojai events; filter by city.'),
  ('eventbrite.com#sb-classes', 'Eventbrite Santa Barbara, classes and workshops (AI reader)', 'https://www.eventbrite.com/d/ca--santa-barbara/classes/', 'generic', 'ai', 0.40, array['community_gathering']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Keyword search page: workshops, art and cooking classes, wellness sessions, each with date and time. Mostly distinct from the all-events pages. Some out-of-area items.'),
  ('museum.ucsb.edu', 'AD&A Museum, UCSB (AI reader)', 'https://www.museum.ucsb.edu/events/', 'generic', 'ai', 0.70, array['arts_theater','culture_spot']::text[], 'goleta'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Art, Design & Architecture Museum events list. The museum reopens Jan 16, 2027; the page lists the reopening reception and a symposium with times. Small page (under 1k chars), few events.'),
  ('sbcds.org', 'Santa Barbara Contra Dance (AI reader)', 'https://www.sbcds.org/contradance/schedule/', 'generic', 'ai', 0.70, array['community_gathering','live_music']::text[], 'downtown'::neighborhood, 'weekly', '100 E. Carrillo St., Santa Barbara, CA 93101', 'active', 'Rebuild Wave 2 (D1). Santa Barbara Country Dance Society contra schedule: 1st and 3rd Sundays, 6 to 9 pm (lesson 5:45) at the Carrillo Ballroom, with caller and live band per date (Dec 6, Dec 25 and onward). The time is stated once at the top, not per date. The page also shows past months and NO DANCE dates the reader should skip.'),
  ('frequencywines.com', 'Frequency Wines (AI reader)', 'https://frequencywines.com/upcoming-events/', 'generic', 'ai', 0.70, array['food_drink_event','live_music']::text[], 'downtown'::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Small events page for the Frequency tasting room (804 Anacapa St) with dated pop-ups and pours, some held elsewhere, so no fixed address. Few events per month.'),
  ('cirweb.org', 'Channel Islands Restoration (AI reader)', 'https://cirweb.org/calendar', 'generic', 'ai', 0.70, array['sports_outdoors_event','community_gathering']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Public volunteer restoration days with dates and times at sites around the South Coast and Ventura County; the reader should keep only SB-area locations.'),
  ('montecitocountrymart.com', 'Montecito Country Mart (AI reader)', 'https://www.montecitocountrymart.com/events', 'generic', 'ai', 0.70, array['community_gathering','food_drink_event']::text[], 'montecito'::neighborhood, 'weekly', '1016 Coast Village Road, Santa Barbara, CA 93108', 'active', 'Rebuild Wave 2 (D1). Squarespace events list: holiday pop-ups, giving tree, kids'' events, each with dates and time. Several multi-week items (Nov 20 to Dec 23).'),
  ('sbacoustic.com', 'Santa Barbara Acoustic Concert Series (AI reader)', 'https://sbacoustic.com/', 'generic', 'ai', 0.70, array['live_music']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Homepage lists upcoming acoustic and folk concerts with dates and times. Most are at the Unitarian Society Parish Hall, but not all, so no fixed address. The page is about 20.6k chars, right at the reader''s 20k window.'),
  ('sbjazz.org', 'Santa Barbara Jazz Society (AI reader)', 'https://sbjazz.org/', 'generic', 'ai', 0.70, array['live_music']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Homepage announces the society''s monthly jazz events, e.g. the Dec 13 holiday party at SOhO, 1 to 3:30 pm. Few events; venues vary.'),
  ('yellowbellytap.com', 'Yellow Belly Tap (AI reader)', 'https://www.yellowbellytap.com/events/', 'generic', 'ai', 0.70, array['food_drink_event','live_music']::text[], 'upper_state'::neighborhood, 'weekly', '2611 De La Vina St., Santa Barbara, CA 93105', 'active', 'Rebuild Wave 2 (D1). Neighborhood tap room events page: weekly specials (Taco Tuesday, Burger & Brew night) plus paint-and-sip and occasional music, each dated. Mostly recurring specials, so the reader should keep only real events.'),
  ('thesymphony.org#youth', 'Santa Barbara Symphony youth ensembles (AI reader)', 'https://thesymphony.org/concerts-events/orchestra-concerts/youth-ensembles-concerts/', 'generic', 'ai', 0.70, array['live_music']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Free youth ensemble concerts (Youth Symphony, Camerata, Philharmonia) with dates and times, next ones in Feb 2027 at Hahn Hall and the Lobero. Second page for thesymphony.org alongside the main orchestra page.'),
  ('sbmm.org', 'Santa Barbara Maritime Museum (AI reader)', 'https://sbmm.org/santa-barbara-events/month/?hide_subsequent_recurrences=1', 'generic', 'ai', 0.70, array['community_gathering','culture_spot']::text[], 'waterfront'::neighborhood, 'weekly', '113 Harbor Way, Suite 190, Santa Barbara, CA 93109', 'active', 'Rebuild Wave 2 (D1). The Events Calendar month view (current month), with title, date and time per item. The list view loses titles. Real events (Festival of Trains Dec 12-13, exhibit opening Dec 10) are mixed with early-closure and holiday-hours notices the reader should skip.'),
  ('livenotessb.com', 'Live Notes SB (AI reader)', 'https://livenotessb.com/', 'generic', 'ai', 0.50, array['live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1). Hand-curated daily live music listings for SB County, grouped by day and town: ''The Red Piano ,  Jason Libs (classic hits) ,  5-8 pm''. Day headers are ''WEDNESDAY ,  December 2'' and dates are not repeated per item. Covers dozens of bars, wineries and restaurants not otherwise readable (Corner Tap, Revolver Pizza, Villa Wine Bar, Lion''s Tale). Also lists Buellton and other North County towns; keep only SB-area towns. Starts with past days of the current week.'),
  ('sbccmusic.com', 'SBCC Music Department (AI reader)', 'https://sbccmusic.com/', 'generic', 'ai', 0.70, array['live_music']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Events calendar strip on the homepage: ''DEC 5 SBCC Choir Concert 7 pm FUMC $20'', through spring. Venues vary (Garvin Theatre, BC Forum, SOhO, churches). Quire of Voyces dates also appear on quireofvoyces.org.'),
  ('patch.com', 'Patch Santa Barbara events calendar (AI reader)', 'https://patch.com/california/santabarbara-ca/calendar', 'generic', 'ai', 0.40, array['community_gathering']::text[], null::neighborhood, 'weekly', null, 'active', 'Rebuild Wave 2 (D1). Server-rendered community calendar grouped by day, each item with time and full address. Many items come from the City and the Public Library (already read directly) plus civic meetings to skip, but it also has gallery, makerspace, school sports and nonprofit events. The page is about 28k chars, so the 20k window covers about the first two days.'),
  ('independent.com#d1', 'Santa Barbara Independent Events Calendar, tomorrow (AI reader)', 'https://www.independent.com/events/?event_date={day+1}', 'generic', 'ai', 0.70, array['community_gathering','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1 B). The Independent calendar for one day ahead of tonight; {day+N} is filled in with that date at read time.'),
  ('independent.com#d2', 'Santa Barbara Independent Events Calendar, in 2 days (AI reader)', 'https://www.independent.com/events/?event_date={day+2}', 'generic', 'ai', 0.70, array['community_gathering','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1 B). The Independent calendar for one day ahead of tonight; {day+N} is filled in with that date at read time.'),
  ('independent.com#d3', 'Santa Barbara Independent Events Calendar, in 3 days (AI reader)', 'https://www.independent.com/events/?event_date={day+3}', 'generic', 'ai', 0.70, array['community_gathering','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1 B). The Independent calendar for one day ahead of tonight; {day+N} is filled in with that date at read time.'),
  ('independent.com#d4', 'Santa Barbara Independent Events Calendar, in 4 days (AI reader)', 'https://www.independent.com/events/?event_date={day+4}', 'generic', 'ai', 0.70, array['community_gathering','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1 B). The Independent calendar for one day ahead of tonight; {day+N} is filled in with that date at read time.'),
  ('independent.com#d5', 'Santa Barbara Independent Events Calendar, in 5 days (AI reader)', 'https://www.independent.com/events/?event_date={day+5}', 'generic', 'ai', 0.70, array['community_gathering','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1 B). The Independent calendar for one day ahead of tonight; {day+N} is filled in with that date at read time.'),
  ('independent.com#d6', 'Santa Barbara Independent Events Calendar, in 6 days (AI reader)', 'https://www.independent.com/events/?event_date={day+6}', 'generic', 'ai', 0.70, array['community_gathering','live_music']::text[], null::neighborhood, 'nightly', null, 'active', 'Rebuild Wave 2 (D1 B). The Independent calendar for one day ahead of tonight; {day+N} is filled in with that date at read time.')
on conflict (key) do nothing;

-- 8. Hand-built page readers run side by side with the AI reader (task 7) ---
-- Feeds and APIs stay. After three nights at 90% or better the nightly job
-- retires the old reader and makes the AI row active.

-- The hand-built reader an AI-read row is being compared with.
alter table public.sources add column if not exists shadow_of text;

-- One row per pair per night: what the old reader found, what the AI reader
-- found, and how many matched. Written by the nightly job only.
create table if not exists public.reader_shadow (
  id          bigint generated always as identity primary key,
  night       date        not null,
  shadow_key  text        not null,
  old_key     text        not null,
  old_count   integer     not null default 0,
  ai_count    integer     not null default 0,
  matched     integer     not null default 0,
  match_rate  numeric,
  counted     boolean     not null default true,
  created_at  timestamptz not null default now(),
  unique (night, shadow_key)
);
alter table public.reader_shadow enable row level security;

-- The side-by-side rows. Status 'shadow': read every night, compared, never
-- published. After 3 counted nights in a row at 90% or better the nightly job
-- retires the old reader and makes the AI row active.
insert into public.sources (key, label, url, lane, parse_method, authority, category_hints, crawl_frequency, status, shadow_of, venue_address, notes)
select v.key, v.label, v.url, 'generic', 'ai', coalesce(o.authority, 0.70), v.hints, 'nightly', 'shadow', v.old_key, v.venue_address,
       'Wave 2 side by side with the hand-built reader ' || v.old_key
from (values
  ('arlingtontheatresb.com#shadow', 'Arlington Theatre (AI reader, side by side)', 'https://www.arlingtontheatresb.com/upcoming-events', 'arlington', array['arts_theater'], '1317 State St, Santa Barbara, CA 93101'),
  ('lobero.org#shadow', 'Lobero Theatre (AI reader, side by side)', 'https://www.lobero.org/whats-on/monthly-calendar/', 'lobero', array['arts_theater', 'live_music'], '33 E Canon Perdido St, Santa Barbara, CA 93101'),
  ('sohosb.com#shadow', 'SOhO (AI reader, side by side)', 'https://tickets.sohosb.com/', 'soho', array['live_music'], '1221 State St #205, Santa Barbara, CA 93101'),
  ('sbma.net#shadow', 'SB Museum of Art (AI reader, side by side)', 'https://www.sbma.net/events/', 'sbma', array['arts_theater'], '1130 State St, Santa Barbara, CA 93101'),
  ('sbnature.org#shadow', 'SB Museum of Natural History (AI reader, side by side)', 'https://www.sbnature.org/calendar/', 'naturalHistory', array['community_gathering'], null),
  ('sbbowl.com#shadow', 'Santa Barbara Bowl (AI reader, side by side)', 'https://sbbowl.com/concerts/', 'sbbowl', array['live_music'], '1122 N Milpas St, Santa Barbara, CA 93103'),
  ('etcsb.org#shadow', 'New Vic Theatre (AI reader, side by side)', 'https://etcsb.org/whats-on/season-2026-2027/', 'newVic', array['arts_theater'], '33 W Victoria St, Santa Barbara, CA 93101'),
  ('independent.com#shadow', 'The Independent (AI reader, side by side)', 'https://www.independent.com/events/', 'independent', array['community_gathering', 'live_music'], null)
) as v(key, label, url, old_key, hints, venue_address)
left join public.sources o on o.key = v.old_key
on conflict (key) do nothing;

-- Downtown SB: the new AI-read row for downtownsb.org/calendar (added with
-- the Wave 2 sources) is compared with the old downtownSB reader while it
-- publishes. Run after that row's insert.
update public.sources set shadow_of = 'downtownSB'
where key = 'downtownsb.org' and shadow_of is null;
