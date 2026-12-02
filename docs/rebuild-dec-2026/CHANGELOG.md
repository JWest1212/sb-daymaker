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
