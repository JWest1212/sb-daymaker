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

## Wave 3 · Look and experience, part 1 to Gate C (December 2026)

**Tokens and type (V1, V2, V5, V6, task 1)**
- Pacific light: ground, surface, ink, muted, rule, accent, accent soft, warm, warm soft and danger, ten colors in all. Seven type sizes, two shadows, 18px corners on cards and pictures, 12px on buttons and chips. The old names point at the new values so nothing breaks while the rest is rolled out.
- Figtree is the only typeface. The serif and the coding typeface are gone from every stylesheet; Tailwind's reset is kept as a copy in `app/tw-preflight.css` with one rule changed so its coding font fallback does not ship.
- The shared stylesheet lost every rule nothing uses any more: 8,003 lines down to 4,261, gradients from 41 to 11 (the rest belong to guides and share pages, restyled after Gate C). Fourteen retired components went with it (the old hero, discovery doors and sheet, one perfect day card, the old header, the skeleton shimmer and others). Every public page was screenshotted at 375px before and after and compared pixel by pixel: nothing changed apart from the signup box, flattened to the card look on purpose.

**Mark and icons (V10, V19, task 2)**
- The arch with the sun beside a Figtree 700 "Daymaker", drawn as SVG. It replaces the old logo everywhere, including share pages, the public frame and the error screen. The app icons (192, 512, maskable, Apple, favicon) are the arch on ink, generated from the mark's own geometry by `scripts/gen-icons.mjs`.

**The card (V3, V5, V6, V14, X8, task 3)**
- One card everywhere: square picture on the left, the when line in the accent color (never cut off), the title, venue and area, a heart at the lower right. No category pills. The description shows only when it adds something; otherwise price, age limit or "Free".
- Pictures come from the illustrated set in `public/art` (Gate B), picked by rules in `lib/art/pick.ts`: the title's subject first, then the first sentence of the description for a small set of subjects (classical, jazz, comedy, dance, film, latin, acoustic), then category, then area. Day or night by start time. Two neighbouring cards do not show the same picture when the subject has another to offer.
- Venue names come from the address by rules in `lib/venueResolve.ts` (a known venue's street, a named place in the address, or a source that reads one venue's own calendar), so a card says "Lobero Theatre" rather than a street.

**Home (V7, V8, V9, V12, V13, X3, X5, X11, X13, S3, tasks 4 and 5)**
- Compact brand bar, three counted tabs (Today, This weekend, This month), one row of category chips with Area first. "Happening now" leads when anything is live; after 3 PM Today reads "Tonight" with "Earlier today" folded. "New since your last visit" and "New" tags from the on-device last visit. Headings read "Tonight · 14 things happening". When nothing else starts tonight, the page says so and offers This weekend.
- The promise line is the title tag and meta description and sits once in the footer.
- Delivery (T6): home is cached and rebuilt every five minutes and after each nightly run, carries Today and This weekend in the first response (about 72 KB of HTML, was about 230 KB), and loads This month on demand from `/api/home/month`.

**Event page (X12, X14, E8, task 6)**
- When and where lead, under the card's picture drawn large. The venue name links to the venue page. "Add to calendar" downloads a standard calendar file for that one event (`/api/calendar/[id]`). The signup block closes the page.

**Venue pages (X12, task 7)**
- `/venue/[key]`, one per venue: what is coming up there as cards, weekly regulars, the address, the venue's own website and directions. The live photo block arrives with Wave 4.

**Saved and My day (X7, P1, P2, P3, tasks 8 and 9)**
- Saved is one heart list, grouped by day, with weekly regulars, places, "No longer listed" and past saves kept (never removed for you). A day with two or more saves offers "See it as a day". The offline and "could not reach" states from Wave 1 are kept. "Been" and the recap are hidden.
- My day (`/day/[date]`) lists that day's saves in time order with an "about" travel time between stops: straight-line distance between venue coordinates, a road allowance, a walk up to 1.2 km by road, driving beyond with town and freeway speeds and five minutes to park. "Open route in Maps" builds one standard directions link with the stops in order. "Share this day" uses the existing `/p/` link.
- The seven-question planner and the concierge builder are removed with their tests. `/plan` redirects to Saved. "Build your day" is gone from the home list.
- How it works is three steps: what a card says, the heart, and a day out of two saves.

**Navigation, guide card, motion and voice (X9, G6, V15, V9, tasks 10 to 12, Gate C pages)**
- Bottom navigation: Happening · Saved · Guides. A guide card appears in the list only when the chosen area matches a guide.
- Motion is press feedback, the sheet slide, the heart fill and the slow live dot, all stopped under reduced motion. No wide-tracked uppercase labels on the Gate C pages (checked by computed style on every element).

**Checks at Gate C**
- At 375px no sideways scroll on home, an event, a venue, Saved, My day and a guide. Home's first HTML is under 80 KB and links every Today and This weekend event. Every card on all three tabs shows a when and a venue or area, and none repeats its title. Tab counts equal the lists. `/plan` answers 308 to `/saved` and no link to it remains.
- The bundle has no retired color and no serif or coding typeface from our code. One string remains inside Next.js's own fallback error screen, which never shows because the site has its own.
- Lighthouse itself could not be installed in the build session. The same measures were taken with throttled Chromium on a phone profile (4x CPU, 150 ms, 1.6 Mbps) and axe-core, the engine behind Lighthouse's accessibility score: home and an event page score about 99 to 100 on performance, with no accessibility violations.

**Database (wave-3.sql):** one read-only function, `public_venue_sources()`, that hands the site the address, name and calendar page of sources that read one venue's own calendar. Nothing dropped or changed. Applied by Claude.

## Wave 4 · Reliability, coverage and art only (December 2026)

**The nightly starts on time (R1)**
- Vercel starts the nightly (daily 07:17 UTC) and the Wednesday edition draft (19:43 UTC) by calling GitHub's workflow_dispatch on `main` with `GITHUB_DISPATCH_TOKEN` (`lib/githubActions.ts`, `/api/cron/start-nightly`, `/api/cron/start-edition`). GitHub's own schedule stays as the backup. A guard job in the workflow skips a timer or scheduled run when the same kind started in the 12 hours before, and lets the run go if it cannot tell. A refused dispatch alerts at once; `/api/cron/nightly-started` (09:00 UTC) alerts when no nightly has started. Every run is named on the Actions page ("Nightly · Vercel timer", "Edition draft · GitHub schedule").

**Coverage (R2)**
- A numbered address on a Santa Barbara street whose blocks lie in one area gives that area (`ingest/streetArea.ts`): Upper State, the Mesa, Goleta (Hollister west of Upper State, Turnpike, Kellogg) and others. Corktree Cellars, CAMA and SB Improv join the seeded venues. The D8 count leaves out civic rows, which never reach the public pool.
- The Independent's listing names only the town, so the reader opens each event page (up to 80 a night) and takes the venue and street from its own event data. The library calendar writes times with an en dash, which the parser missed: every timed library event had been dropped as having no start (717 in a week).
- A listing whose own venue or address names a town outside the 8 areas (Solvang, Los Olivos, Ojai, Ventura, the Getty) is dropped as `out_of_area`. A street named for a town ("Los Olivos St") is not the town.
- Outside Downtown in the coming week: 27.3% on December 4, about 36% expected once the rules run (D8 target 30%), so no new sources were added. Still not read well: the Draughtsmen calendar (times), Live Notes, and Independent date pages that say only "Santa Barbara".

**Email tracking (R3, R4)**
- The webhook secret is in Vercel; a preview send recorded its open on December 4. The site refresh after each nightly needs `CRON_SECRET` in GitHub too; without it pages refresh within 5 minutes anyway.

**Art only (6.4, tasks 6 to 8 and 10)**
- Every picture is S06 art. No photographs, no uploads, no outside photo service. Cards, event and place pages, guides, shared lists and plans, link previews and structured data show the painting. A list moves to the subject's other variant when the card above shows the same painting.
- The nightly no longer fetches, refreshes or stores any photo. The Images desk, the catalog, review and edition photo pickers, the venue photo pools and every photo API route are gone; new rows land with no photo, and quality and confidence scores count the art as the picture. `GOOGLE_PLACES_KEY` stays for opening hours and closed-business checks only.
- `wave-4-google-images-delete.sql` empties `venue_photos` and `image_cache` and clears the photo fields on `things` (place IDs stay). A one-off workflow input, "stored photos", deletes the 126 copied Google photos and the 4 unused email JPEGs from storage, which refuses SQL deletes.

**After the merge (December 5)**
- Ran `wave-4.sql` and the photo delete statements; a second run changed 0 rows. The workflow deleted the 126 copied Google photos and the 4 unused email JPEGs.
- Jim's yes: the 135 Google photos in `edition-media/things` and the 79 photos the old email pipeline copied into `edition-media/sources` go too, and the email pick records stop pointing at them. Pictures in emails sent before Wave 5 go blank.
- The edition desk's per-pick editor and its subject box are removed. The send builds every word and picture from the data and never read what they saved. Swap, reorder, Approve, Hold and Reset stay.

**Guide maps and the mark (tasks 9 and 11)**
- Guide map numbers sit on the text-safe roof color (5.7:1, was 3.4:1). The arch mark and wordmark components and their styles are deleted.

**Database (wave-4.sql):** archives the 7 published events outside the area and gives Paseo Nuevo and the Pollock Theater their stated addresses. No new tables or columns.

## Wave 5 · Digest, to Gate D (December 2026)

**Schedule (E2, task 1)**
- One edition, dated the Thursday it goes out, covering Friday from 5 PM to Sunday. The Wednesday draft runs in the GitHub worker at 19:43 UTC (11:43 AM Pacific, done well before 17:00) in place of that run's intake; the send is Vercel cron, Thursday 15:00 UTC (07:00 Pacific in winter, 08:00 in summer). The Sunday edition, its copy pools and the week-ahead type are gone from the send path. The workflow's manual run is one `edition` input: draft, preview, dry-run or dry-run-stale, with an optional date.
- The nightly intake moves from 07:00 to 07:17 UTC. GitHub may drop scheduled runs at the top of the hour when it is busy, and the 07:00 run of December 3 never started; the last scheduled run before that was September 20, before Wave 1's keepalive.

**Selection (E3, N02, task 2)**
- Rules build a shortlist of 20 by the Wave 2 quality score after removing classes and programs, meetings, weekly programs, holiday notices, anything without a venue, anything without its own picture, and the leads of the last 12 editions (`lib/edition/shortlist.ts`). The Sonnet editor (`claude-sonnet-5-5`, once a week, ids only, with the API's server-side fallback to `claude-sonnet-5`) picks the lead and three more against "would a local text this to a friend?". If the call fails or returns ids not on the list, the top four by score. A pin overrides the lead.

**Layout and words (E1, E5, E6, E7, tasks 3 and 4)**
- Subject "Lead at Venue, and N more this weekend"; preheader the three day counts; no greeting and no rotating phrases. A small brand header, the count, the best four with their art (made once per picture as JPEG in `edition-media/art/`, since many mail apps do not show WebP), then Friday, Saturday and Sunday with counts, up to six one-line rows and "See all N on Saturday" to the weekend page. Each pick: when, where, price and one sentence only when it passes X8. One column on the Wave 3 colors written out for mail apps; no sideways scroll at 375px or 320px. The old renderer, selector and copy pools are deleted.

**Checks (E4, task 5)**
- Before the draft is stored and again at the send: intake ran in 36 hours; every pick starts after the send, its link answers a real request (our own pages must answer; another site fails only when the page is gone) and it has its own picture; the lead passes the E3 rules; at least 15 events. A failing pick other than the lead is replaced from the shortlist. Only the count failing sends the short edition ("A quiet weekend in Santa Barbara: 9 things happening.") and tells Jim. The intake or lead failing holds the edition (`skipped`, "Held: ...") and alerts once.
- Sending switch for Gate D: `app_settings.edition_sending`. While it is off the draft is held for Gate D and Jim gets a preview with the check results; nothing goes to the list.

**Footer (E12, task 6)**
- Same address and one-tap unsubscribe. New "Share this" link to the edition's page.

**Weekend page, ask on save, share page (E9, tasks 7 to 9)**
- `/weekend` is "This weekend in Santa Barbara": the email's list by day, with day anchors, programs folded, and the signup block; rebuilt every five minutes and when an edition goes out.
- After a visitor's first save, one dismissible line: "Want the weekend sent to you on Thursdays?" Never twice on a device, and not for someone who signed up on it.
- `/edition/[date]` is each sent edition's public page with a subscribe button. Editions sent before the rebuild go to `/weekend`.

**First email and placements (E10, E8, tasks 10 and 11)**
- Confirming sends the current edition at once when one went out in the last six days (once per subscriber, `subscribers.welcome_edition_at`); otherwise the page names the next Thursday at 7 AM.
- Signup block: in the feed after the first few events and at the end of every event, venue and guide page (added to guides).

**Measure (E11, N05, task 12)**
- The webhook verifies with `RESEND_WEBHOOK_SECRET`, counts opens and clicks by the edition tag, and now keeps who opened and clicked (a one-way hash of the address, never the address) and clicks per link. The Monday note adds one line: readers, opened, clicked, most-clicked event.
- Found on December 4: production has no `RESEND_WEBHOOK_SECRET`, so the live webhook answers every call "not configured" and nothing is counted. That, as well as the old address, is why opens and clicks read zero. Setting it in Vercel is Jim's step; the counter test waits for it.

**Sample page and removals (N04, R09, tasks 13 and 14)**
- `/digest/sample` shows the latest sent edition's page with past events left out, or this weekend built live when none went out in six days.
- The Google photo re-hosting step is gone from the draft and the swap route. The per-pick editor, swap picker and image editor stay for Wave 7.
- Rows dated each Sunday and Thursday to December 31 are held placeholders, so the code still on `main` could not draft or send the old twice-weekly edition while this wave was built.

**Database (wave-5.sql):** the `app_settings` table with the sending switch (off); `editions.content`, `checks`, `preview_sent_at`; new tables `edition_reader_events` and `edition_link_clicks` with the `increment_edition_link_click` function; `subscribers.welcome_edition_at`. Nothing dropped or changed. Applied by Claude.

## Wave 6 · Search pages and collections (December 2026)

**Pages (T7, G7, tasks 1 and 2)**
- `/tonight`, `/live-music`, `/free`, `/family`, one `/area/[slug]` for each of the 8 areas, and every venue page. Each states its date range and count under the heading ("Dec 3 to 9 · 30 things happening"). The collections are these pages: "Free this week" is `/free`, "Family this weekend" is `/family` (the weekend, then "After this weekend"), "Live music tonight" leads `/live-music` (the next 7 days). Area pages cover 30 days by day, the weekly regulars and the places there. Every list links the others; the footer links the five topic pages.

**Sitemap and past events (task 3)**
- The sitemap adds the 4 topic pages, the 8 area pages and every venue page that lists something; events leave it once they are over. Their pages stay, say so, and link "See what's next at [venue]".
- 248 addresses live before this wave, 266 after (the spec's 86 predates the catalog's growth).

**Structured data (task 4)**
- ItemList (each entry the event's own page) and a breadcrumb on every list, area, venue and weekend page.
- Checked five events against Google's Event fields: all pass after two fixes. 16 upcoming rows had an end before their start (the page's local end stored as UTC), so a 6 to 9 pm show read as over by 1 PM; an end before the start is now ignored everywhere, and the gate reads a zoneless end as Santa Barbara time. An Event with no venue name of its own now names the venue its page shows. Google's validators refuse automated requests from the build machine; Jim checks five links by hand.

**Areas**
- New nightly area rule: a row with no area takes the area of the venue it resolves to. Island Brewing reads "Carpinteria".

**Database (wave-6.sql):** no schema change. 60 published rows with no area were given one (38 Downtown, 14 Goleta, 7 Carpinteria, 1 Waterfront); only empty columns were written. Applied by Claude.

## Art · the S06 Mission fresco set (December 2026)

- Every card picture is replaced with the S06 Mission fresco set Jim chose: 182 paintings, a day and a night version of each of the 91 subjects, under the same names in `public/art`, so `lib/art/pick.ts` and the manifest's subjects are unchanged. Each painting carries a Santa Barbara element, and night is a warm, light dusk, never navy.
- 15 are Jim's own paintings from Gemini chat and 167 came from the Gemini API ($28.14). Every one went through an automatic check and Claude's own look; 38 were remade and 21 cropped. The full record is on the branch `claude/sb-daymaker-logo-brief-j0pyf8` (`docs/rebuild-dec-2026/s06-full-set/`).
- The email's JPEG copies of each picture now live in `edition-media/art/s06/`, so the Thursday email converts the new art instead of reusing the old copies. The 4 old copies in `edition-media/art/` were never used by a sent email and are deleted in Wave 4 (section 6.4, step 4). (Corrected in Wave 4: this line used to say the old copies stay for emails already sent.)
- The new paintings are more detailed, so the files are larger: about 12 KB per card picture (was 7) and 95 KB per large one (was 38).

## Colors and banner · Soft terracotta and the brand banner (December 2026)

- The site's colors are now the Soft terracotta palette (3D) Jim chose on December 4 from a mockup of the live site with every round 1 palette. It fit the S06 paintings best of the 36: the average distance from its colors to the colors measured in the 182 paintings was the smallest. Stucco `#FAF5EC` is the page, ink `#403A36` the text, a deepened ocean `#377196` the links, buttons, tabs and nav, and sun `#E8BC6E` anything live.
- Two tokens join the palette for the roof red: `--roof` (`#C27A5D`) for saved hearts and fills, and `--roof-text` (`#99553A`) for event times on cards and event pages. Every text color clears 4.5:1 on the page and on white, so the accessibility rule now names `--roof-text` beside ink, muted and accent. The legacy names the guides still read (terracotta, gold, sage, the deep ocean of the guide cards) point at Soft terracotta colors too. The token file is the same in `app/` and `Core Project Files/`.
- The theme color, the install manifest and the app icons (the arch on ink) use the new colors.
- Jim's painted banner, the waterfront at golden hour with the "Santa Barbara Daymaker" wordmark, replaces the mark-and-wordmark bar at the top of every page, the share pages and the error pages. It is shown whole at full width (99 px tall on a 390 px phone, 142 px at the 560 px desktop column), from three WebP sizes in `public/brand/` (20 to 48 KB). Search is a round button over the water at its right. The banner scrolls away with the page, so the filter bar and day headings now pin to the very top of the screen.

## Emails and link previews · Soft terracotta (December 2026)

- Every email now wears the Soft terracotta colors: the Thursday email and its preview for Jim, the confirmation and restore-link emails (with a matching dark mode), the alert emails and Monday note, and the nightly ingest digest. In the Thursday email, times on the pick, the rows and the day lists are roof red, as on the site's cards. The confirmation email also fits a phone now: its card was a fixed 600 px and ran off a 390 px screen.
- Every link preview image uses the palette, from one `OG` set of colors in `lib/seo/ogCard.tsx`. The event and guide previews were blank before: the preview renderer ignores the `inset` shorthand, so their dark backing never drew and the white title sat unreadable on cream. They now spell out the four sides and show the title over an ocean-to-roof backing.

## App icon · the painted pin (December 2026)

- The Home Screen icon is now Jim's painted icon: the roof red map pin with the "D" over the Santa Barbara coast. iPhones and iPads get the picture at its own 180 px; Android gets 192 and 512 px sizes and a shaped (maskable) version, where the picture sits at 82% with its sky and sea carried out to the corners so a circle crop never clips the pin. The browser tab icon (`favicon.ico`, 16, 32 and 48 px) is the same picture.
- `scripts/gen-icons.mjs` makes every size from `scripts/assets/app-icon-source.png`. The SVG arch icon is gone from the manifest (Android would have picked it over the PNGs), and the service worker's cache is bumped to `sbd-v6` because it keeps a copy of `icon-192.png`.
- A phone that already has the app on its Home Screen keeps the old icon until it is removed and added again.

## Wave 7 · Cockpit, beside the old tabs to Gate E (December 2026)

Built on December 4 on its own branch, before Wave 4 merged; brought onto current `main` and finished on December 5.

**One screen (C1, C4, task 1)**
- `/admin` is the cockpit: one status, the Needs you items, a search box and six health lines (nightly intake, live in the next 7 days against 150 to 250, sources, Thursday email, site, guides), each a dot, a number and one sentence. Phone first: one column, every control at least 44px on the control itself, tokens only. It reads again every minute while open. The bar shows the painted pin (the arch mark went in Wave 4).
- Green "All clear" uses the accent color with a check mark (the tokens have no green). The status is red whenever the last good intake run is more than 36 hours old or the run log cannot be read, and that item cannot be dismissed.
- The site line counts errors from the error log. Uptime cannot be measured from inside the app, so it says the site is up when the page rendered.

**Needs you and alerts (C2, task 2)**
- Items come only from the C2 conditions: intake missed a night or its volume collapsed, the site erroring, an edition held or sent short, a visitor flag ("Fix the time" or "Open the event", and Done), a guide stop whose listing is no longer live. Other items can be dismissed.
- A new subscriber is an alert only: the first four of a day one by one, from the fifth on one line the next morning, never an address. The first visitor flag of a day is also an alert.

**Search and edit (C6, task 3)**
- Search finds any event, place or venue; a venue opens its events. The editor hides or shows, changes the title, time or venue, chooses the picture's subject and variant from the S06 set (or goes back to automatic), and pins the event as its day's lead. No photo upload.
- Every change writes `audit_log` with the steps to restore it, and answers with a 10-second Undo.
- Hide sets the row to draft with `hidden_at`; the nightly rescue step skips hidden rows, so it stays hidden until shown.
- A pin now puts the event first in its day's list on the site (home, list pages, `/weekend`) and stays the email lead in the edition window. A chosen picture is never swapped by the no-repeat rule.

**Sources and edition (C5, C7, tasks 4 and 5)**
- `/admin/sources`: each source's name, last result, and Pause or Resume.
- `/admin/edition`: "Sending is on" or "Sending is off until you approve" with one button. Turning it on asks once (it is Gate D) and sends nothing itself; the next Thursday goes at its normal time. Then the preview, when it sends, which checks passed, and one Hold button. Holding raises nothing. Releasing after the send time re-runs the checks and sends at once.

**Beside the old tabs (task 7)**
- Login, two-step and `/cockpit` land on `/admin`; the old tabs gain "New cockpit" first and stay reachable by address for seven days, until Gate E. Nothing was deleted.

**Acceptance (December 5):** 375px and 320px with no sideways scroll and every control at least 44px on all screens (home all clear, home red, sources, edition with sending off, on and the confirm open, the editor), pass after two fixes (the two-step banner link and the All day checkbox were under 44px). Intake stopped 36 hours reads red, pass (tests, and the live reading at 39 hours on December 4). Hide leaves the public catalog and Undo restores it, pass (tests; live on December 4, 241 to 240 to 241). A visitor flag appears as an item and closes in one tap, pass (tests; live test row on December 4, then deleted). 1,360 tests, type check, lint and the production build pass.

**Database (wave-7.sql):** `things.hidden_at` and `things.art_variant`; new table `cockpit_dismissals` (RLS on, service role only); a read policy on `hero_pins` so the site can see pins. Nothing dropped or changed. Applied by Claude on December 4; checked again December 5, nothing new to run.
