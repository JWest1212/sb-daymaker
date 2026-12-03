# Rebuild changelog

One short entry per wave (spec section 1, rule 9).

## Wave 1 · Restore and trust (December 2026)

**Nightly job and alarms**
- Nightly intake moved to 07:00 UTC, with a keepalive step that re-enables the workflow so GitHub's 60-day rule cannot switch it off. Node actions updated.
- Heartbeat (daily, 20:00 UTC) now fails loudly when `ALERT_TO` is missing, and emails once per condition per day when: no successful run in 36 hours, a normally productive source returns nothing three nights running, or nightly volume drops below half its 14-night median. Sends are recorded in `alert_log`.
- Monday note (Mondays 07:00 Pacific): last run, events live in the next 7 days against the 150 to 250 target, sources working, site errors this week, latest backup.
- Daily housekeeping (16:00 UTC): expires edition drafts whose date passed, sends one reminder to signups pending 7 days, expires signups unconfirmed after 14 days.

**Nightly intake (ingest)**
- Sources are never paused automatically. A source that normally yields and has come back empty or errored three nights running is listed as silent in the nightly email and alerted by the heartbeat.
- Venue lookup reads the `venues` table instead of an 11-entry list in code.
- The AI page reader's output cap rose to 8,192 tokens; a cut-off answer is detected and the page is split and re-read. Each AI-read site gets its own run row with its cost.
- Sources not marked active are skipped with the reason logged. Titles are cleaned at landing, and events with an address but no area go through the area rule.
- `ingest/run.ts` split from 2,485 lines into a 128-line orchestrator over `ingest/steps/` (fetch, check, dedupe, describe, publish, report, backup). One-off backfill modes deleted. A failing side pass no longer stops the run.
- Weekly backup: things, venues, sources, guides, guide_stops, editions and recurring schedules as gzipped JSON in the private `backups` bucket, last 8 kept. Subscribers and any email column are never exported.
- The venue matcher only proposes a new venue for a place or for an address several unmatched events share, never an event's own title.

**Admin lock**
- The cockpit and every `/api/admin` and `/api/review` route now require an email listed in `ADMIN_EMAILS`. Anyone else signed in gets 401.
- Two-step sign-in: a one-screen page to scan a QR code with an authenticator app. Until Jim enrolls, his email is let in with a banner asking him to; after that the code is required on every sign-in.

**Truthful health and public safety net**
- Cockpit home shows the full date and time of the last successful run, turns red past 36 hours, and lists active, paused and silent source counts instead of "every source reported healthy".
- Server and page errors are saved to `error_log`; more than 5 in an hour emails `ALERT_TO`, at most once an hour. New error screens for public pages.
- Email forms (subscribe, restore link) allow 3 emails per address and 5 per visitor per hour; over the limit the answer is identical to success.
- Content security policy header added. Three database functions get a fixed search path.

**Counts and leftovers**
- Home page has one result count. Filter tiles count only events (not always-open places) and tiles with nothing in them are hidden.
- Events that have already ended no longer appear in any time filter, in My day, or in an email at send time.
- Return visits: the device keeps a visit number and last-visit date; the visit number rides on existing analytics events within Vercel's two-property limit.
- Data repairs (SQL): 7 dead sources retired, the remaining paused sources set back to active, the Friday Montecito farmers market published, 3 duplicate markets merged, the Carpinteria blurb corrected, past edition drafts expired.

**Deploy checks**
- New `ci` workflow runs tests, type check and lint on every pull request. The lint errors (77 by the time the work started) are cleared: real fixes where small, one-line exceptions with a stated reason where code legitimately reads storage or the clock after load.

**Database (wave-1.sql):** new tables `email_rate_limits`, `alert_log`, `error_log`; `subscribers.reminded_at` and status `expired`; private storage bucket `backups`. Separate, confirm-first: `wave-1-cleanup.sql` removes the September test flag and the 31 test share links.

## Wave 2 · Funnel (December 2026)

**No review queue (C3, D3, task 1)**
- The nightly path is now gate, de-duplicate, describe, verify, publish or drop. The AI reader quotes the exact words that state each date and time; code checks those words are on the fetched page (`ingest/verify.ts`). A miss goes to one batched second AI check per page (date real, venue real, not a duplicate). Pass publishes; anything else is dropped with a reason and counted. Nothing waits for a person.
- Rows land as `published`. A leftover pass decides any row still in `needs_review` (older rows, a cockpit undo): trusted structured sources publish, anything else is held. The November green-chip rule and the confidence bands are retired.

**Date-only events (D2, task 2)**
- A stated date with no clock time is stored as all-day (`things.all_day`), up to 14 days long. Cards say "All day Sat" or "Sat to Sun"; event pages "Saturday, Dec 12, All day". Search data, page titles, the plan, Saved, the email and the cockpit all read it. A time is still never guessed.

**More sources (D1, D5, tasks 3 to 6)**
- 60 new pages for the AI reader, so it reads 70 sites: theaters, tasting rooms, bars with music, galleries, museums, a bookstore, gardens and historic sites, the film festival's theatres, the Granada's resident companies (Symphony, CAMA, State Street Ballet), community and district calendars (Downtown SB, Patch, AllEvents), Eventbrite's Santa Barbara listing pages, and the Independent's calendar for each of the next six days (a `{day+N}` placeholder in the address is filled in at read time). Busy calendars are read nightly, the rest weekly; unchanged pages are skipped.
- Blocked and left out: Edhat (its robots file disallows our reader), Visit Santa Barbara (challenge page), Noozhawk (JavaScript calendar, rate limited), UCSB Arts and Lectures (waiting room), Opera Santa Barbara (JavaScript only). Their events reach us through the calendars above.
- The AI reader keeps only South Coast events (Santa Barbara to Carpinteria) and leaves out Ventura, Ojai and other towns that listing pages mix in.
- Ticketmaster is on and publishing. The old Eventbrite reader, which found nothing, is retired in favor of its listing pages.

**Side by side (task 7)**
- Eight hand-built page readers (Arlington, Lobero, SOhO, SBMA, Natural History, SB Bowl, New Vic, the Independent) now run next to an AI-read copy of the same page, and Downtown SB's new AI row is compared with its old reader. The copy is read every night and never published; each night's match rate is kept in `reader_shadow`. After three counted nights in a row at 90% or better the old reader retires and the AI row goes live. Feeds, APIs and fixed schedules stay as they are.

**Ranking and grouping (D4, task 8)**
- One quality score (`things.quality_score`) orders events inside each day: venue, ticketed, rarity, number of sources, source trust. `editorial_weight` stays as an optional nudge. Library and class programs fold into one row per day that opens on tap.

**Chores (C8, task 9)**
- Recurring events from trusted sources go straight to the schedule. A venue attaches automatically when the name and the location together clear a confidence line; otherwise the event stays unmatched. Rows with no area get one nightly from the same area rule, now including the town named in the address.

**Suggestions (C9, task 10)**
- The suggest form asks for the event's page. The date, and time when given, must be on that page (or pass the second check); otherwise the suggestion is dropped and counted.

**Search data (R06, task 11)**
- Event structured data names the venue as the location, adds the end time and price when known, and includes an image only when it is our own art. Page titles carry the date and the venue.

**Funnel report (task 12)**
- The nightly email leads with the coming week against the D8 targets (150 to 250 events, at least 30% outside Downtown, library and city under 25%) and lists each source's funnel: fetched, new, duplicate, verified, second check passed, dropped with reasons, published. Each night's D8 numbers are kept in `nightly_metrics`.

**Restore links (task A)**
- A restore request now always makes a new saved copy under a new link and never overwrites an earlier one, and the link goes only to the address by email: the response no longer carries it when an email was sent.

**Art (Wave 4 groundwork)**
- The full illustrated set is in `public/art`: 91 variants across 51 subjects and areas, each in day and night, as WebP at 1024 and 256 pixels with a `manifest.json`. Every picture passed the face, lettering, logo and corner-mark check; frames the model drew are trimmed off by `scripts/art/finish.py`, and pictures set on a field or floating on a blank background were redrawn. Cost about $32 including the Gate B samples.

**Database (wave-2.sql):** `things.all_day`, `verify_method`, `quality_score`; funnel columns on `source_runs`; new tables `nightly_metrics` and `reader_shadow`; `sources.shadow_of`; `create_save_restore` made insert-only; 60 new `sources` rows and 8 side-by-side rows; the old Eventbrite row retired. Applied by Claude in two parts: the schema before merge, the source rows once the new code is live.
