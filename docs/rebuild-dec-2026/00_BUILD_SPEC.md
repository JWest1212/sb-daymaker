# SB Daymaker Rebuild: Build Spec for Claude Code

Version 1.5 · December 4, 2026 (Jim's answers before Wave 4) · Owner: Jim · Repo path for this file: `docs/rebuild-dec-2026/00_BUILD_SPEC.md`

**What changed in 1.5:** Jim answered every open question before Wave 4 (section 3, item 25). The site shows generated art only: no photo uploads by anyone, so the owned-photo feature (V16) is dropped. The painted banner and pin are the final logo. Search Console is done. Claude Code may add sources to reach the outside-Downtown target without asking. The 4 unused email pictures are deleted in Wave 4.

**What changed in 1.4:** Jim decided on December 4 that the site uses no Google images at all. Every event and every place shows S06 art; the only photographs allowed are ones Jim owns. Section 3, item 24 records the decision. Section 6.4 is now the removal plan, the live photo route is no longer built, and Google photos drop out of the cost table.

**What changed in 1.3:** Section 0 records where everything stands on December 4. Waves 2, 3 (to Gate C), 5 (to Gate D) and 6 are live, and so are four brand changes made outside the waves: the S06 Mission fresco art, the Soft terracotta colors, Jim's painted banner and the painted pin app icon. Section 3 items 17 to 23 record the decisions those replaced. The nightly schedule is not reliable (item 17), so the next session (Wave 4, task R1) restores the original T1 method. Waves 4, 7, 8 and 9 gain the follow-ups found since December 2.

**What changed in 1.2:** Wave 1 is merged and live (Gate A results are recorded at the start of Wave 2). Wave 2 gains two tasks from the Wave 1 report: close the restore-link hole and decide `CRON_SECRET`.

**What changed in 1.1:** Wave 0 is done (section 6, Wave 0, records what was found). The scheduler fix (T1), error tracking (T2) and the leaked-password setting (R15) now use methods that need no keys, tokens or accounts from Jim; section 3 items 13 to 16 explain why. Wave 1 gains a weekly backup. The Resend webhook is already repaired. Search Console needs one DNS record, moved to Wave 6.

## 0. Where things stand (December 4, 2026)

**Live on www.sbdaymaker.com**

| Work | Pull requests | State |
|---|---|---|
| Wave 0 · Owner setup | none | Done December 2 |
| Wave 1 · Restore and trust | #25 | Done; Gate A passed December 2 |
| Wave 2 · Funnel | #26, #27 | Done. 8 hand-built readers are still running side by side with their AI copies until each clears 3 nights at 90% |
| Wave 3 · Look and experience | #28 | Done to Gate C. The guide pages are the one public surface not yet restyled (moved to Wave 8) |
| Wave 4 · Images | art in #27, then #32 | Art done (S06 set, 182 paintings). The rest of Wave 4 is open |
| Wave 5 · Digest | #29 | Built and live to Gate D. Sending is off (`app_settings.edition_sending` is false), so nothing reaches subscribers yet |
| Wave 6 · Search pages | #30 | Done, including Search Console (Jim, December 4) |
| Brand: S06 art, Soft terracotta, painted banner, painted pin icon | #32 to #35 | Done December 4. Details in `docs/rebuild-dec-2026/CHANGELOG.md` and Jim's production log of December 4 |
| Wave 7 · Cockpit | see the PR | Live beside the old tabs from December 5; Gate E after seven days |
| Waves 8, 9 | none | Not started |

**Live numbers (December 4)**
- 168 events in the next 7 days. The coming week against D8: 175 events (target 150 to 250, met), library and city 12.6% (under 25%, met), outside Downtown 25.7% (target 30%, **missed**). 85 of the week's events have no area, which pulls the outside-Downtown share down.
- Nightly funnel: 2,071 listings fetched, 226 published. The largest drops are "no start time" (710), "no address" (419) and past dates (214).
- Sources: 95 active, 8 running side by side, 8 retired. Subscribers: 3 confirmed.
- **Pictures today:** published events almost all show art (403 have no stored photo; 5 still carry one). Published places do not: 50 show a stored Google photo and 17 a Wikimedia photo. Storage holds 126 copied Google photos under `edition-media/things-1200`; the database holds 470 venue photo rows and 1,285 image cache rows. Wave 4, section 6.4 removes all of it.
- **Nightly runs since the rebuild:** GitHub's schedule fired once (run #138, December 4, about 8½ hours late); the December 3 run never started. Every other run was started by hand. See section 3, item 17.

**Waiting on Jim**
1. Gate D: approve the first new Thursday edition (Wave 5). The Wednesday draft sends Jim a preview with its check results; Jim replies "approve Gate D" and Claude turns sending on.
2. Set `RESEND_WEBHOOK_SECRET` in Vercel (Production) to the signing secret shown on the Resend webhook page, so opens and clicks are counted. Production has none, so every webhook call is refused. Jim has not done it yet and wants the steps (Wave 4, R3).
3. Create one GitHub token for the nightly job (Wave 4, task R1). About three minutes, steps given in that task.
4. Read once and reply OK to the statements that delete stored Google pictures (Wave 4, section 6.4, step 4).
5. Nothing else. Search Console is done, and the logo, picture and source questions are answered (section 3, item 25).

---

This is the single build spec that comes out of the December 2026 assessment and its three decision boards (Platform, Look and feel, Digest/Planner/Guides/Cockpit). Every decision below was made by Jim. Where his answers collided, section 3 records how the collision was resolved.

---

## 1. How to use this spec

**Read first, in this order:** `Core Project Files/CLAUDE.md` (canon v11), this file, then the live code. Live code is the source of truth for how things work today. Where this spec conflicts with canon v11 or any older doc, this spec wins, and the last task of each wave is to update `CLAUDE.md` so the canon matches what shipped (target: canon v12 when Wave 9 closes).

**Standing rules for every wave**

1. Never use an em dash or an en dash anywhere: code, comments, copy, commit messages, docs. Use a comma, a period, or the middle dot (·).
2. Jim never runs terminal commands. Anything he must do is listed as an Owner action in plain words with the exact screen to open.
3. Database changes are additive only. Write each wave's SQL to `docs/rebuild-dec-2026/ddl/wave-N.sql`, show it to Jim once per wave, and he pastes it into the Supabase SQL editor. No drops, no renames, no destructive changes to existing columns. Deleting rows of derived or test data is allowed where a task says so, as a separate reviewed statement.
4. Run the acceptance checks yourself and report results. Stop for Jim only at the gates named in section 5. Everything else proceeds without asking.
5. The live app stays deterministic. AI runs only in nightly or scheduled batch jobs (Haiku for volume, Sonnet for the weekly editor), never per visitor request.
6. The Trust Rule holds: ranking and the email never read sponsor fields. No revenue features are in scope.
7. Running cost stays near $45 to $75 a month in total. Any task that would add a recurring cost not listed in section 8 stops and asks.
8. Phone first, light only. Test every public screen and the cockpit at 375px wide. No sideways scrolling anywhere.
9. Keep docs lean. Do not write new long specs. Record what changed in `docs/rebuild-dec-2026/CHANGELOG.md`, one short entry per wave.
10. Work on a branch per wave and open a pull request. Each wave must leave the site working.

---

## 2. Decisions register

### 2.1 Board 1: Platform (answers of Dec 2)

| ID | Decision |
|---|---|
| R01 to R15 | All restore items included. R04 is already done. |
| X3 | One row of about eight category chips, with Area as one button at the start. One tap filters. No sheet. |
| X5 | Filter bar hides on scroll down and returns on scroll up. |
| X7 | Saving is one heart. "Been", the recap and passport promises are hidden. Existing saves are kept. |
| X8 | Facts first on cards. A code check drops any description that repeats the title or venue and shows price, age limit or "Free" instead. Full descriptions stay on the event page. |
| X9 | Bottom tabs are named **Happening · Saved · Guides**. |
| X11 | Build now: a "New" tag on events added since this visitor's last visit, and a "New since your last visit" group at the top when there are any. Stored on the device only. |
| X12 | Build now: one page per venue with its upcoming events, address and a link out. Venue names on cards and event pages link to it. |
| X13 | Build now: after mid-afternoon the Today tab is titled "Tonight" and starts with events that have not begun. Earlier ones fold into a small "Earlier today" row. |
| X14 | Build now: an "Add to calendar" button on the event page only. No feeds, no accounts. |
| D1 | Add all four source groups: grow the AI reader to 60 to 80 venue sites; community calendars (Edhat, Noozhawk, the Independent past its first page); Visit Santa Barbara and Downtown SB calendars; Ticketmaster back on and Eventbrite rebuilt from its public listing pages. |
| D2 | Events with a stated date and no clock time are accepted and shown as "All day" or a date range. Never guess a time. |
| D3 | AI-read dates are verified in plain code: the date and time must literally appear on the source page. See section 3, item 1, for what happens on a fail. |
| D4 | Rank everything with a quality score. Library and class programs collapse into one row per day that opens on tap. |
| D5 | For venues that block the intake, use the free route first: resident companies' sites and the community calendars. |
| D6 | One alert email only when something is off, plus a red, amber or green health status in the cockpit. |
| D7 | Move the hand-built source readers to the AI reader now. See section 3, item 4, for the safety rule. |
| D8 | Funnel target: 150 to 250 distinct events a week, at least 30% outside Downtown, library and city programs under 25% of the feed. |
| I3 | 40 art subjects plus 8 area fallbacks. Busy subjects get 3 to 6 variants. Subject list is in Appendix A. **As built: 91 variants across 51 subjects and areas (section 3, item 19).** |
| I4 | Art is lit by start time. With generated art this means a day version and a night version of each image. |
| I5 | Google photos stop for events. For places they are loaded live from Google on the place's own page only, never stored, with a $15 monthly cap. See 6.4. **Superseded December 4: no Google images anywhere (section 3, item 24).** |
| T1 | Vercel starts the nightly job and GitHub runs it. Remove GitHub's own schedule. |
| T2 | Error tracking plus an uptime check, both on free tiers. |
| T3 | Measure return visits with an anonymous counter on the device: visit number and days since last visit, sent with analytics events. No cookies, nothing identifying. |
| T4 | Tests and a type check run before every deploy and block a bad one. Clear the 74 lint errors once. |
| T5 | Protect the public email forms with a limit kept in the database: a few emails per address and per visitor each hour, then a polite "try again later". |
| T6 | Home page sends the first view only (today and the weekend), loads the rest on demand, and is cached and rebuilt every few minutes and after each nightly run. |
| T7 | Build the full set of search pages: tonight, this weekend, live music, free, family, each of the 8 areas, and every venue. |
| T9 | Split the nightly job into named steps while it is open for repairs. Delete one-off modes that have done their job. |
| T10 | Delete everything listed as dead code. |
| S1 | Order: restore, then funnel, then experience. Images and search pages follow. |
| S3 | The product promise: **"What's happening in Santa Barbara today, this weekend, and this month."** |

Owner checks K1 to K5 were not answered. They are Owner actions in Wave 0.

### 2.2 Board 2: Look and feel (answers of Dec 2)

| ID | Decision |
|---|---|
| V1 | Direction: **Pacific light**. Ground `#F4F7FA`, ink `#0E2238`, muted `#5B6B7C`, rule `#E1E7EE`, accent `#0B6BCB`, warm (anything live) `#F2A33A`, card surface white. **Superseded December 4: Soft terracotta (section 3, item 18).** |
| V2 | Typeface: **Figtree** throughout (400, 500, 600, 700, 800). The serif and the coding typeface are retired on every public surface. |
| V3 | Card shape: **picture on the side, every card**. Square picture about 100px, then when, title, venue. No large top-picture cards in lists. |
| V4 | Card pictures: **an illustrated set in one locked style**, generated from one fixed style instruction, no visible watermark, reviewed by Jim before use. A six-sample test comes first (Gate B). **Superseded: S06 Mission fresco (section 3, item 19).** |
| V5 | Cards are white with soft depth on the tinted ground. No outline. Shadow: `0 1px 2px rgba(14,34,56,.06), 0 8px 22px rgba(14,34,56,.08)`. |
| V6 | Corner rounding: 18px on cards and pictures, 12px on buttons and chips. One radius system. Fully round pills only for the live tag. |
| V7 | Breadth is shown as numbers on the time tabs: **Today · This weekend · This month**, each with its live count. "This month" means the next 30 days. |
| V8 | "Happening now" is a group at the top with a live marker. Each event in it shows a live tag and when it ends. The group disappears when nothing is on. It uses the same side-picture cards. |
| V9 | Voice: plain, specific and numeric in the product; local voice in guides and the email. Use "happening", not "on": **"Tonight · 14 things happening"**. |
| V10 | Mark: an arch with the sun in it, beside a sans "Daymaker" wordmark. App icon is the arch on ink. One mark on every page, including where Plan used its own logo. **Superseded December 4: painted banner and painted pin (section 3, item 20).** |
| V11 | Local signature: **color and light only**. No arched pictures, no tile strip, no skyline band. The arch lives in the mark alone. |
| V12 | Top of screen: compact brand bar (mark, wordmark, search) then the three counted tabs. No hero. **Superseded December 4: the painted banner (section 3, item 21).** |
| V13 | Bottom navigation: light bar, fine line above, accent marks the active tab. |
| V14 | Category is carried by the picture, with one accent color. No colored category pills. |
| V15 | Motion: small purposeful touches only (press feedback, sheet slide, heart fill, slow live dot). Everything stops under reduced-motion. |
| V16 | Real photographs: natural color, one crop shape, photographer credited in small type. **Dropped December 4: no photographs at all, generated art only (section 3, item 25).** |
| V17 | The hand-drawn guide maps stay hand-drawn and are recolored to the new ink and accent. |
| V18 | The new look applies to everything public in one pass: site, email, share pages, link preview cards, app icon, error and offline screens. |
| V19 | Claude Code draws the mark, wordmark, icons and any code-drawn art from this spec. Jim approves samples. |

### 2.3 Board 3: Digest, planner, guides, cockpit (answers of Dec 2)

| ID | Decision |
|---|---|
| N01 to N15 | All repairs included. |
| E1 | The email is **the weekend list**: one count, the best four with pictures, then everything else by day in one line each, every line linking to the site. |
| E2 | Thursday only. The Sunday edition is retired. |
| E3 | Rules make a shortlist and an AI editor makes the final pick, against one test: would a local text this to a friend? |
| E4 | Checks before every send, with an honest short edition in a quiet week. If the intake is down or the lead fails, do not send, and alert. |
| E5 | Words are facts first, generated from the data. Subject is the lead plus the count. No greeting. |
| E6 | The email matches the new site's look. |
| E7 | Pictures: the same event art as the site, on the best four only. |
| E8 | Signup lives in the feed after the first few events, and at the end of every event and guide page. |
| E9 | Growth: a public "This weekend in Santa Barbara" page that mirrors the email; an ask at the moment someone first saves; a share link in every email to that edition's public page. |
| E10 | A new subscriber confirms, then receives the current edition straight away. |
| E11 | Four numbers (readers, opened, clicked, most-clicked event) as one line in a weekly all-clear note. |
| E12 | Keep the current mailing address in the footer. |
| P1 | The planner shrinks to **"My day"**: what a visitor saved for a date, in time order, with travel between stops. No questions, no generator. |
| P2 | My day is reached from Saved only, once two or more things are saved for the same day. |
| P3 | A finished day can open its route in Maps and be shared as a link. |
| G1 | Six new guides, in this order: When family visits; The Waterfront and Harbor; With little kids; The Mission and the Riviera; Free Santa Barbara; Date night. That makes eight. |
| G2 | Each guide is one Claude Code session from a short brief, with one review by Jim. |
| G3 | Area guides get a hand-drawn map. Situation guides do not. |
| G4 | Guides stay true by automatic weekly checks plus a re-read every six months. |
| G5 | Each area guide shows a live "Happening this week" strip near the top. |
| G6 | A guide card appears in the home feed **only when it matches the active filter**. |
| G7 | Standing collections are built with the search pages (T7). |
| G8 | Remove the passport and stamps. |
| C1 | The cockpit becomes one screen: status, "Needs you", and search. |
| C2 | What may reach Jim: intake missed a night or volume collapsed; site down or erroring; an edition held back or sent short; a visitor flag; a guide stop that looks closed; a new subscriber joined. |
| C3 | Items the checks cannot decide get a second AI check, then publish or drop. Nothing waits. |
| C4 | Rebuild the remaining cockpit screens for one thumb, in the new look. |
| C5 | Health view: one status and six plain lines. |
| C6 | Manual controls that stay: hide or unpublish any event; edit a title, time or venue; hold the next email; pause or resume a source; pin the lead for a day; choose pictures by hand. |
| C7 | Edition desk becomes a preview and a Hold button. |
| C8 | Automate venue matching and recurring events. |
| C9 | Keep the public "Suggest an event" form and run suggestions through the same automatic checks. |

---

> **Changed, December 4, 2026.** V1: the colors are now the Soft terracotta palette (3D), with the roof red for event times and saved hearts; the values and their contrast are in `app/sbdaymaker_tokens.css`. V12: the compact brand bar is replaced by Jim's painted brand banner, shown whole across the top with search over it, scrolling away with the page. See the changelog.

## 3. Where answers collided, and how each is resolved

1. **D3 says a failed date check "waits for you". C3 says nothing waits.** C3 wins because Jim wants near-zero cockpit time. A failed code check goes to one second AI check. Pass publishes, anything else is dropped and counted. There is no review queue.
2. **D6 is an alert email only when something is off. E11 puts four numbers in a weekly all-clear note.** Both exist: alerts are immediate and only for the C2 list; one short all-clear note goes out every Monday morning so silence is trustworthy.
3. **C2 adds "a new subscriber joined" as an alert.** Send it immediately while there are fewer than five a day. Above that, roll them into one daily line.
4. **D7 moves all hand-built readers at once.** Read as: every reader that scrapes a web page moves to the AI reader. Readers of true structured feeds or APIs (Ticketmaster's API, any iCal or RSS feed) stay as they are, because a feed is more reliable than reading a page. Safety rule: each source runs both ways for three nights and the old reader is deleted only when the AI reader finds at least 90% of what it found.
5. **V3 side-picture cards and V4 rich illustrated art.** The art will mostly be seen at about 100px square. Every image must be composed with the subject centered and readable at that size. The same files are used larger on the event page and on the email's best four.
6. **V8's mock showed a large featured card. V3 says side pictures on every card.** The "Happening now" group uses side-picture cards with the live tag.
7. **V11 removes arched pictures but V10 keeps the arch mark.** Correct as answered: the arch appears in the mark and app icon only.
8. **R09 says restart the email. E3 and E4 say it must choose and check itself first.** The old digest is not restarted. Sending stays off until the rebuilt digest passes Gate D in Wave 5. Restarting the old one would resume sending library programs as the lead.
9. **X7 hides "Been" and G8 removes the passport.** This retires the older principle that been-marking is the keystone of a memory loop. Remove the principle from the canon.
10. **C6 keeps "pin the lead for a day" though the home page no longer has a hero.** A pin now means: that event sits first in its day's list on the site and is the email lead if it falls in the edition window.
11. **C6 keeps "choose pictures by hand".** For an event or a place: pick a different art subject or variant. Nothing else; no photo uploads (item 25).
12. **I5 and Jim's note on Google photos.** Superseded by item 24: no Google photos at all.
13. **T1 chose "Vercel starts it, GitHub runs it".** That needs a GitHub access token stored in Vercel, which Jim would have to create and paste, and Vercel has no such token today. Wave 0 also showed the GitHub schedule is not currently disabled. To keep Jim's steps at zero, the intent of T1 (a nightly job that cannot silently lapse and is ready by morning) is met another way: keep GitHub's schedule, move it earlier, add a keepalive inside the workflow that uses GitHub's built-in token, and rely on the Wave 1 alarm as the backstop. If Jim later wants the original method, it is one token and a small change.
14. **T2 chose error tracking plus an uptime check on free tiers.** A third-party error tracker needs an account and a key pasted into Vercel. Errors are instead captured inside the app and emailed through Resend, which is already set up. The external uptime check stays optional (Wave 1, task 12) because it is the only way to hear about the whole site being down, and it needs only a two-minute sign-up with no key.
15. **R15 included leaked-password protection.** Supabase refused it because the organization is on the Free plan, not Pro as older project notes say. With public sign-ups off and one admin account, the setting is dropped unless the plan is upgraded.
16. **Supabase Free plan.** The project has no paid-plan backups. Wave 1 adds a weekly export of the main tables to a private storage bucket (subscribers excluded from any file outside the database). Upgrading to Pro stays Jim's choice and is not required by this spec.
17. **The nightly schedule (T1, revisited December 4).** Item 13 kept GitHub's own schedule with a keepalive to spare Jim a token. In practice GitHub's scheduler has fired once since the rebuild, about 8½ hours late, and skipped December 3 entirely; the keepalive stops the 60-day shutoff but cannot make GitHub run on time. The original T1 is restored: Vercel cron starts the job through GitHub's `workflow_dispatch` at 07:17 UTC, using a fine-grained GitHub token stored in Vercel as `GITHUB_DISPATCH_TOKEN`. GitHub's schedule stays as a backup that exits at once if a run already started in the last 12 hours. Jim creates the token once (Wave 4, task R1); it is the only way to get a run that starts on time.
18. **V1 Pacific light became Soft terracotta (3D), December 4.** Chosen from a mockup of the live site against every round 1 palette, as the closest fit to the colors in the S06 paintings. `app/sbdaymaker_tokens.css` is the source of truth. Two roof red tokens were added: `--roof` for fills only and `--roof-text` for event times. Every text color clears 4.5:1. Colors written out by hand for mail apps and link previews live in `app/layout.tsx`, `app/manifest.ts`, `lib/edition/render.ts`, `lib/email/transactional.ts`, `lib/alerts.ts`, `ingest/digest.ts` and `lib/seo/ogCard.tsx`; any future palette change updates all of them.
19. **V4 and Appendix B became the S06 Mission fresco set.** Jim reviewed 16 styles and chose S06: warm plaster texture, soft painted light, a Santa Barbara element in every picture, no symmetrical compositions, no cartoon look, and night as a warm light dusk, never navy (this replaces I4's "deep navy sky"). 182 paintings: day and night for each of 91 variants across 51 subjects and areas (I3's "40 plus 8" as built). 15 were painted by Jim in Gemini chat and 167 made through the Gemini API. The files kept the earlier names, so `lib/art/pick.ts` is unchanged.
20. **V10 arch mark became Jim's painted marks, December 4.** The painted waterfront banner is the header on every page and the painted roof red pin with a "D" is the Home Screen and browser tab icon. The arch `Mark` component remains in code and `Wordmark` is unused. Jim confirmed on December 4 that the painted marks are the final logo (item 25).
21. **V12 compact brand bar became the painted banner.** Shown whole at the full column width (99 px tall on a 390 px phone), it is the link home, carries search as a round button over the water, and scrolls away with the page so the filter bar and day headings pin to the top.
22. **Art spend went past the estimate.** The spec estimated $20 to $60 one time. Actual: about $32 for the first set (Wave 2, now replaced), $22.92 for the style and color rounds, and $28.14 for the S06 set: about $83 in all. No further art spending is planned.
23. **Gate D is a switch, not a deadline.** Wave 5 put the send behind `app_settings.edition_sending`. Until Jim approves, each Wednesday draft is held and only Jim gets the preview. Turning it on is one database update Claude can make once Jim says so.
24. **No Google images, December 4 (replaces I5 and the live photo plan in 6.4).** The site shows generated S06 art for every event and every place, chosen by `lib/art/pick.ts` (places already map by category to subjects such as dinner, cocktails, wine, museum and makers market, with the area painting as fallback). There are no photographs on the site at all: not Google's, not any other service's, and no uploads (item 25). No Google photo is fetched, shown, copied or stored, and the `/api/place-photo` route is not built. The same rule covers the other photo services the old waterfall used (Wikimedia, Pexels and similar): they go too, so every picture on the site is S06 art. **Not in scope:** Google's text data, which carries no image. The place ID, opening hours (`ingest/venueData.ts`) and closed-business checks (`ingest/adapters/googlePlaces.ts`) stay, so `GOOGLE_PLACES_KEY` stays, limited to those two calls. If Jim later wants Google out entirely, those three are the only things left to remove.
25. **Jim's answers before Wave 4 (December 4).**
    - **Art only.** Nobody uploads photos: not visitors, not Jim. V16 and every "owned photo" path are dropped. The only picture control in the cockpit is changing an item's art subject or variant.
    - **Google text stays.** Opening hours and the closed-business check keep using Google (no pictures).
    - **Logo is final.** The painted banner and painted pin are the brand. Delete the arch `Mark` and the unused `Wordmark` (Wave 4, task 11). No more logo rounds.
    - **No larger originals.** The banner and icons stay as they are; nothing to add to the repo.
    - **Delete the 4 unused email pictures** in `edition-media/art/` (Wave 4, section 6.4, step 4).
    - **Sources:** Claude Code may add new sources to reach 30% outside Downtown without asking, then report the list (Wave 4, R2).
    - **Search Console** is done.
    - **Email secret:** not yet set; Jim wants the steps (Wave 4, R3).
    - **Gate D:** once Jim approves a Wednesday preview, subscribers get the very next Thursday edition.

---

## 4. Waves at a glance

| Wave | Name | Outcome | Gate | Status (Dec 4) |
|---|---|---|---|---|
| 0 | Owner setup | Accounts, keys and checks only Jim can do | none | Done |
| 1 | Restore and trust | Nightly intake runs, alarms reach Jim, admin locked, nothing lies about health | **Gate A** | Done |
| 2 | Funnel | 150 to 250 events a week with no review queue | funnel report after 7 nights | Done; outside-Downtown share open (Wave 4, R2) |
| 3 | Look and experience | New look on every public screen, My day, venue pages | **Gate C** | Done except the guide pages (Wave 8) |
| 4 | Images, plus reliability fixes | Nightly job on time, photo machinery retired, no Google images | **Gate B** (passed) | Art done; next session |
| 5 | Digest | Self-running Thursday email with checks, signup and growth hooks | **Gate D** | Built; waiting on Jim's approval |
| 6 | Search pages | Full set of lasting pages and collections | none | Done |
| 7 | Cockpit | One honest screen that fits a phone | **Gate E** | Beside the old tabs; Gate E about December 12 |
| 8 | Guides | Guide platform changes, guide page restyle, then six guides | **Gate F**, once per guide | Not started |
| 9 | Close out | Dead code gone, canon v12 | none | Not started |

Gate B (art samples) runs in parallel from Wave 1 because it needs Jim's eye and nothing else depends on its timing until Wave 4.

---

## 5. Gates (the only places to stop for Jim)

- **Gate A, end of Wave 1.** Jim confirms: he received a test alert email; he enrolled two-factor on the new screen (about two minutes with an authenticator app on his phone) and can sign in with it, and a second account cannot; the cockpit shows today's date on the last run. Optional: the UptimeRobot monitor from Wave 1, task 12.
- **Gate B, art samples.** Six images from the locked style (Appendix B), shown side by side at 100px and at 600px, each in day and night lighting. Jim approves the style, asks for a change, or switches to the fallback. No batch generation before approval.
- **Gate C, new look preview.** A preview deployment with the new home, one event page, one venue page and Saved, with real data. Jim approves before the look is rolled across every other surface.
- **Gate D, first new edition.** The first rebuilt edition is sent to Jim only, with the check results listed. He approves, and the next Thursday goes to the list.
- **Gate E, cockpit deletion.** After the one-screen cockpit has run for seven days beside the old tabs, Jim approves deleting the old screens.
- **Gate F, each guide.** One preview link per guide. Jim approves or sends notes once.

---

## 6. The waves

### Wave 0 · Owner setup (done December 2, 2026)

Done by Claude in Jim's browser, with Jim signing in:

- **K1, nightly job:** run #133 started manually at 12:46 Pacific and succeeded in 9m 48s. It published 85 events; events in the next 7 days went from 1 to 49. The workflow's schedule is not disabled. Runs #131 and #132 are stuck "Queued" and GitHub refused to cancel them ("Failed to cancel workflow"); they do not block new runs.
- **K2:** Vercel Web Analytics is on.
- **K4:** the Resend domain sbdaymaker.com is verified. The Resend webhook to the site was disabled and pointed at `sbdaymaker.com`; it now points at `https://www.sbdaymaker.com/api/webhooks/resend` and is enabled.
- **K5:** Supabase public sign-ups are off (confirmed after reload).
- **Vercel settings added (Production):** `ALERT_TO`, `ADMIN_EMAILS` and `DIGEST_TO`, all `jwlight89@gmail.com`. `DIGEST_TO` is the address today's heartbeat reads. They take effect at the next deployment; Vercel's Redeploy did not respond, so the first Wave 1 merge applies them.
- **K3:** the Search Console domain property for sbdaymaker.com exists under jlightbo@grad.bryant.edu, waiting for one DNS record (Wave 6, task 5).
- Not possible: leaked-password protection (Free plan, see section 3 item 15).
- Found: Vercel has no `GITHUB_DISPATCH_TOKEN`, so the cockpit's "Run now" and restock buttons cannot work today. They are removed in Wave 7.
- Moved to Gate A: two-factor enrollment, because the cockpit has no screen for it until Wave 1.
- Image generator: default stands (6.4, "Who generates").

### Wave 1 · Restore and trust

**Scope:** R01, R02, R03, R05, R07, R08, R10, R11, R12, R13, R14, R15, T1, T2, T3, T4, T5, T9 (start), D6, N01, N03, N06, N07, N12, N13, N14, N15.

**Tasks**

0. **Bring this spec up to date.** If `~/Downloads/SBDaymaker_Rebuild_Build_Spec.md` exists and says Version 1.1, copy it over `docs/rebuild-dec-2026/00_BUILD_SPEC.md` and commit it before anything else.
1. **A nightly job that cannot lapse (R01, T1, see section 3 item 13).** Keep the GitHub schedule in `.github/workflows/ingest.yml` and move the nightly cron to 07:00 UTC (11 PM Pacific standard time) so that even GitHub's usual delay of several hours finishes before morning. Add a keepalive step that re-enables the workflow through GitHub's API using the built-in `GITHUB_TOKEN` (grant `actions: write` in the workflow's permissions), so the 60-day inactivity rule can never switch it off. Update the Node version the workflow uses to clear GitHub's Node 20 deprecation warning. Leave the deprecated no-op at `app/api/cron/nightly/route.ts` alone. If the session has a way to force-cancel runs #131 and #132, do it; otherwise ignore them.
2. **Alarms that cannot be silent (R02, D6).** `app/api/cron/heartbeat/route.ts` currently returns ok when its address variable is unset. Make it fail loudly when `ALERT_TO` is missing. Alert when: no successful nightly run in 36 hours; a source that normally yields returned nothing three nights running; total new-plus-seen volume fell by more than half against its 14-night median. One alert per condition per day.
3. **Monday all-clear note.** One short email every Monday 07:00 Pacific: last run time, events live in the next 7 days against the D8 target, sources working out of total, site errors in the week, and (after Wave 5) the four email numbers.
4. **Fix the pause rule (R03).** `updateSourceBaselines` in `ingest/run.ts` pauses a source after five runs with nothing new. Change it to react only when a source returns nothing at all or errors, count nights not runs, and alert instead of pausing. Provide SQL to set the 26 paused sources back to active, except those retired in task 9.
5. **Lock the admin (R05).** `getAdminUser` in `lib/reviewServer.ts` treats any signed-in user as admin. Require the user's email to be in `ADMIN_EMAILS` and require a verified second factor. Apply the same check to every `/api/admin/*` and `/api/review/*` route. Build a one-screen phone-friendly enrollment page: after sign-in, if no factor exists, show a QR code for an authenticator app and a box for the six-digit code. Jim enrolls at Gate A. Until he has enrolled, allow his email in without the factor so he cannot be locked out.
6. **Truthful health (N01).** On the existing cockpit home, show the full date and time of the last successful run, and show red when it is older than 36 hours. Replace "every source reported healthy" with counts of active, paused and silent sources from the database. This is a stopgap until Wave 7.
7. **Venue lookup (R07).** `resolveVenue` in `ingest/gate.ts` uses an 11-entry list in code. Resolve against the `venues` table instead.
8. **AI reader limits (R08, R10).** `ingest/extract.ts` caps output at 2,048 tokens with no check. Raise the cap, detect a truncated answer by its stop reason, and when truncated split the page and read it in parts. Log one run row per AI-read site, not one lump.
9. **Retire dead sources (R13).** Mark as retired any reader that has never returned a listing and will not be rebuilt (AllEvents and similar). Keep Granada, Eventbrite and UCSB for Wave 2.
10. **Counts and leftovers (R11, R14, N06, N15).** One count on the home page, computed once. Filter counts exclude evergreen places when they say "today". Run title cleaning at landing. Send events with an address but no area through the area rule. Confirm the weekly clean-up archives ended events; 429 of 434 published dated events are in the past. No public surface, the email, or My day may read a past event as current. Hide filter labels that have zero events.
11. **Small repairs (N03, N07, N12, N13, N14).** Expire any edition draft whose date has passed. Send one reminder to subscribers pending more than 7 days, then expire unconfirmed signups at 14 days. Move the farmers markets waiting in the queue into the recurring schedule. Stop the venue matcher from proposing events as venues. After Jim confirms, clear the test flag of September 21 and the 31 share links of September 21 and 22.
12. **Public safety net (R12, T2, see section 3 item 14).** Add an error screen for public routes in the current look (it is restyled in Wave 3). Capture server and page errors inside the app (Next.js `onRequestError` and the error screens) into a small `error_log` table, and email `ALERT_TO` through Resend when more than 5 occur in an hour, at most once an hour. Show the count in the Monday note. Optional for Jim, listed at Gate A: a free UptimeRobot monitor on `https://www.sbdaymaker.com` that emails him; give him the exact two-minute steps.
13. **Email form limits (T5).** `app/api/subscribe/route.ts` and `app/api/restore-link/route.ts`: at most 3 emails per address per hour and 5 per visitor per hour, counted in a small table. Over the limit returns the same friendly message as success so nothing is revealed.
14. **Return visits (T3).** On each visit, keep on the device a visit number and the date of the last visit. Send only "visit number" and "days since last visit" as properties on existing analytics events. This also powers X11 later.
15. **Deploy checks (T4).** Run the existing tests (79 files) and a type check in CI on every pull request and block merge on failure. Clear the 74 lint errors.
16. **Security housekeeping (R15).** Add a content security policy header and fix the three database functions flagged for a mutable search path. Leaked-password protection is not available on the Free plan (section 3 item 15).
18. **Weekly backup (section 3 item 16).** Once a week, from the nightly job, export the main tables (things, venues, sources, guides, guide_stops, editions, recurring schedules) as compressed JSON to a private Supabase storage bucket, keeping the last 8. Subscribers are not exported. Report the latest backup date in the Monday note.
17. **Nightly job structure (T9).** While `ingest/run.ts` (2,485 lines, about 40 modes) is open, split it into named steps in separate files: fetch, check, de-duplicate, describe, publish, report. Delete one-off backfill modes that have done their job. Finish in Wave 2.

**DDL intent:** a rate-limit table (address hash, visitor hash, hour, count); alert log table (condition, day, sent); per-site run rows if the current table cannot hold them.

**Acceptance checks**

- The workflow file has the earlier schedule, the keepalive step and `actions: write`; a manual run completes and the keepalive step succeeds.
- A deliberately thrown test error lands in `error_log` and, past the threshold, sends one alert.
- One weekly backup file exists in the private bucket and contains no subscriber data.
- With `ALERT_TO` unset in a test environment the heartbeat returns an error, not ok.
- A second Supabase user who is not in `ADMIN_EMAILS` gets 401 from `/admin/today` and from one admin API route.
- The cockpit home shows a dated last run and is red when the last run is older than 36 hours.
- The fourth subscribe request for one address within an hour sends no email.
- CI fails on a deliberately broken test.
- After the first full night: at least 17 sources report, none is auto-paused, and the home count matches the list.

**Gate A.**

### Wave 2 · Funnel

**Scope:** D1, D2, D3, D4, D5, D7, D8, C3, C8, C9, T9 (finish), R06.

**Tasks**

0. **Bring this spec up to date.** If `~/Downloads/SBDaymaker_Rebuild_Build_Spec.md` says Version 1.2 or later, copy it over `docs/rebuild-dec-2026/00_BUILD_SPEC.md` and commit it first.

**Gate A results (December 2, done by Claude in Jim's browser):** the Wave 1 SQL and the September cleanup ran in Supabase (3 new tables, 36 sources active, 7 retired, the `backups` bucket made, 1 flag and 31 share links deleted). PR #25 was merged and deployed (production `44dc191`). The Monday note test email was delivered. Nightly run #134 succeeded in 11m 36s with the keepalive step green: 90 events published, 76 in the next 7 days, 176 upcoming, and `sbd-backup-2026-12-02.json.gz` written. GitHub has no `CRON_SECRET` secret. The branch rule requiring "tests, types, lint" on `main` was waiting for Jim's GitHub Mobile confirmation. Jim enrolls two-factor himself.

- **A. Close the restore-link hole (found in Wave 1).** The restore-link form lets anyone overwrite another address's saved list and receive that address's restore link. Fix it so a restore link is only ever sent to the address that owns the list and nothing is overwritten without that address confirming.
- **B. `CRON_SECRET` for the nightly page refresh.** It is missing from GitHub, so the end-of-run refresh is skipped and pages refresh within 5 minutes instead. If Vercel shows the value as readable, give Jim three exact steps to copy it into GitHub, Settings, Secrets and variables, Actions. If not, leave it: the 5-minute refresh is acceptable. Do not create or rotate the secret yourself.

1. **No queue (C3, D3).** The publish path becomes: gate, de-duplicate, describe, verify, publish or drop. Verification in code: the date and the time string read by AI must literally appear in the fetched page text. A fail goes to one second AI check that answers three questions (is the date real, is the venue real, is this a duplicate). Pass publishes. Anything else is dropped with a reason and counted. Nothing waits for a person. The green-chip rule from November becomes this single path.
2. **Date-only events (D2).** Accept a stated date with no clock time. Store it as all-day or as a range. Cards and pages say "All day" or "Sat to Sun". The rule against guessing a time stays.
3. **Grow the AI reader (D1 A).** From 10 to 60 to 80 venue sites: theaters, tasting rooms, bars with music, galleries, museums, bookstores, UCSB Arts and Lectures, the film festival. A site is one table row. Claude Code proposes the list as a table (name, URL, area) and adds it without waiting, since any site can be paused later from the cockpit.
4. **Community and district calendars (D1 B, C).** Edhat, Noozhawk, the Independent past its first page, Visit Santa Barbara, Downtown SB. Every listing links back to its source. Never copy a description: write our own from the facts.
5. **Ticketmaster and Eventbrite (D1 D).** Turn Ticketmaster back on (it was paused by the faulty rule). Rebuild Eventbrite from its public listing pages through the AI reader.
6. **Blocked venues (D5).** For the Granada and any venue that blocks cloud runners, read the resident companies' sites (symphony, opera, ballet) and rely on the community calendars. No paid relay.
7. **Move hand-built readers (D7).** Apply the rule in section 3, item 4: page scrapers move to the AI reader after a three-night side-by-side with at least 90% match; structured feeds and APIs stay.
8. **Ranking and grouping (D4).** One quality score orders every list: venue weight, ticketed or not, rarity (one-off beats weekly), number of sources that list it, and source trust. Library and class programs collapse into one row per day ("12 library and class programs") that opens on tap. The same score feeds the email shortlist in Wave 5. Remove reliance on hand-set editorial weights; keep the column as an optional override.
9. **Automate the chores (C8).** Recurring events from trusted sources go straight into the recurring schedule. Venue matches above a confidence line attach automatically; below it the event stays unmatched, which only costs a missing venue link.
10. **Suggestions (C9).** Items from the public "Suggest an event" form go through the same path as any source. They never publish without passing verification.
11. **Event data for search (R06).** Event structured data uses the venue name (not a street address) as the location name, includes end time and price when known, and includes an image only when it is our own art. Page titles carry the date and the venue.
12. **Funnel report.** The nightly report records, per night and per source: fetched, new, duplicate, verified, second-check passed, dropped with reason, published.

**DDL intent:** all-day and end-date fields on things if not present; quality score column; drop-reason enum values; `sources` rows for new sites.

**Acceptance checks**

- An event whose page says "Saturday, December 12" with no time publishes as "All day".
- An AI-read event whose time string is not on the page is not published by the code check alone.
- No item has the status "needs review" after a nightly run.
- After 7 nights, the report shows weekly distinct events, share outside Downtown, and library plus city share, each against the D8 target (150 to 250, at least 30%, under 25%). If a target is missed, list the three sources that would close the gap and add them.

### Wave 3 · Look and experience

**Status, December 4.** Done to Gate C in #28. Items 1 and 2 were later changed by the December 4 brand work (section 3, items 18, 20 and 21). Share pages, link previews, offline and error screens, the confirm and unsubscribe pages and transactional emails took the Soft terracotta colors on December 4. Still open from item 13: the guide pages' own restyle, now Wave 8, task 6.

**Scope:** V1 to V3, V5 to V15, V18, V19, X3, X5, X7, X8, X9, X11, X12, X13, X14, T6, S3, P1, P2, P3, E8 (placements only), G6, N08 to N10 (moot once the generator is removed).

Build order: tokens, mark, card, home, event page, venue page, Saved and My day. Stop at **Gate C**. Then everything else in V18.

**Tasks**

1. **Design tokens.** Replace the palette, type, radius and shadow tokens in `app/sbdaymaker_tokens.css` with the V1, V2, V5 and V6 values. Target a small system: at most 8 type sizes, 10 colors, 2 shadows, no gradients except where art needs one. The current stylesheet holds about 40 type sizes, 41 colors, 21 shadows and 47 gradients; delete what is no longer referenced.
2. **Mark (V10, V19).** Draw the arch with the sun as SVG, the "Daymaker" wordmark in Figtree 700, and the app icon set. Replace every logo instance, including the planner's separate one.
3. **The card (V3, V5, V6, V14, X8).** One card component used everywhere: square picture on the left, then the when line in the accent color, the title, the venue and area. A heart at the lower right. No category pills. Description appears only when the X8 check says it adds something; otherwise price, age limit or "Free". "When" is never cut off.
4. **Home (V7, V8, V12, V13, X3, X5, X13, X11, S3).** Compact brand bar; three counted tabs Today · This weekend · This month; one row of about eight category chips with Area first; then lists. "Happening now" group first when anything is on. After 3 PM the Today tab reads "Tonight" with "Earlier today" folded. "New since your last visit" group and "New" tags from the on-device last-visit date. Section headings follow V9: "Tonight · 14 things happening". The promise line from S3 is the page's title tag and meta description, and appears once in the footer, not as a hero.
5. **Delivery (T6).** Home is cached and rebuilt every few minutes and after each nightly run. It carries Today and This weekend in the first response and loads This month on demand. Stop serializing the whole catalog into the page (today about 230 KB of HTML per request).
6. **Event page (X14, X12).** When and where lead. Venue name links to the venue page. "Add to calendar" downloads a standard calendar file for that one event. Signup block at the end (E8).
7. **Venue pages (X12).** One per venue: upcoming events as cards, address, link out, and the venue's art. No photographs (section 3, item 24).
8. **Saved and My day (X7, P1, P2, P3).** Saved is one heart list. When two or more saved things share a date, Saved offers "See it as a day". My day lists them in time order with travel time between stops from a simple distance estimate between venue coordinates (label it "about"). "Open route in Maps" builds a standard maps directions link with the stops in order (no paid API). "Share this day" reuses the existing share link path; `/p/[token]` pages stay readable.
9. **Remove the planner generator (P1).** Delete the seven-question flow, the concierge builder and their tests (`components/plan/*`, `lib/plan/*` except what My day reuses). `/plan` redirects to Saved. Remove the "Build your day" block from the home feed.
10. **Navigation names (X9).** Happening · Saved · Guides.
11. **Guide card in feed (G6).** A guide card appears in a list only when the active area or category filter matches that guide.
12. **Motion and voice (V15, V9).** Apply the motion rule and remove decorative animation. Rewrite product strings to the plain numeric voice. Remove wide-tracked uppercase labels.
13. **Everything else public (V18).** After Gate C: guides pages, share pages, link preview images, offline and error screens, the confirm and unsubscribe pages, transactional emails. The digest template is rebuilt in Wave 5 on the same tokens.

Until Wave 4 lands, cards use the existing code-drawn motifs recolored to the new palette as a temporary picture.

**Acceptance checks**

- At 375px: no sideways scroll on home, event, venue, Saved, My day, a guide.
- First response for home is under 80 KB of HTML and contains crawlable links to every event in Today and This weekend.
- Every card shows a day or time and a venue or area. No card shows a description equal to its title.
- Tab counts equal the number of items in each list.
- `/plan` redirects; no link to the old planner remains.
- A text search of the public bundle finds no serif or coding typeface and none of the retired hex colors.
- Lighthouse on a phone profile: performance 90 or better, accessibility 95 or better on home and an event page.

**Gate C.**

### Wave 4 · Images, plus reliability fixes (the next session)

**Status, December 4.** Tasks 1 to 4 are done: Gate B passed, the S06 set is live (section 3, item 19) and `lib/art/pick.ts` assigns subjects, variants and day or night by rules. Task 5 moves to Wave 7. This session builds R1 to R4 first, then tasks 6 to 11 and the removal plan in 6.4.

**R1. Make the nightly job start on time (critical, section 3, item 17).**
- Owner step for Jim, given exactly in this order before any code: on GitHub open Settings (his profile, not the repo), Developer settings, Personal access tokens, Fine-grained tokens, Generate new token. Name `sbd-nightly-dispatch`, expiration 1 year, repository access "Only select repositories" with `sb-daymaker`, permission Actions: Read and write. Generate, copy, then in Vercel add it as `GITHUB_DISPATCH_TOKEN` (type Secret, Production) and redeploy. Never ask for the token in chat.
- Code: a Vercel cron at 07:17 UTC calls `workflow_dispatch` for `nightly-ingest` on `main` through the existing `lib/githubActions.ts` (the cockpit's restock button already reads `GITHUB_DISPATCH_TOKEN`, so the same token also makes that button work). The GitHub `schedule:` stays as a backup and its first step exits successfully if a run started in the last 12 hours. Wednesday's 19:43 UTC edition draft is dispatched the same way. The heartbeat also alerts when no run has started by 09:00 UTC.
- Acceptance: the cron route dispatches a run that completes; a second dispatch within 12 hours exits at the guard; the next two nights each start within 15 minutes of 07:17 UTC.

**R2. Close the outside-Downtown gap (D8).** The coming week sits at 25.7% against 30%, and 85 events have no area. First, find why those 85 have no area and fix the rule so most get one. Then, if still under 30%, add the sources that would close the gap (Goleta, Carpinteria, Montecito, Isla Vista and the Funk Zone are the likely areas) without asking Jim, and report the list of what was added. Report the "no start time" (710) and "no address" (419) drops by source, and fix any source whose listings plainly state a time or a venue that the reader misses.

**R3. Count opens and clicks.** Jim has not set `RESEND_WEBHOOK_SECRET` yet. Give him the exact steps (Resend, Webhooks, the sbdaymaker endpoint, copy the signing secret; Vercel, Environment Variables, add it as a Secret for Production; redeploy). Once set, send one test event and confirm the counters move.

**R4. Wave 2, task B (`CRON_SECRET`).** Not recorded as done. Apply Wave 2, task B as written.

**Scope of the remaining image tasks:** V17, section 3 item 24 (no Google images, art for every event and place), retire the photo waterfall, event link previews.

**Who generated (history).** The first set came from a scripted Gemini batch. The S06 set that replaced it came from Jim's Gemini chat (15) and the Gemini API (167). No further generation is planned; a new subject or variant follows the S06 rules on the branch `claude/sb-daymaker-logo-brief-j0pyf8`.

**Tasks**

1. **(Done.) Gate B first.** Six subjects (live music, farmers market, on the water, wine tasting, theater, hike), each in day and night lighting, shown at 100px and 600px. Approval locks the style prompt.
2. **(Done, as S06.) The set (I3, I4).** 40 subjects plus 8 area fallbacks (Appendix A). Busy subjects get 3 to 6 variants. Each image in day and night lighting. Expect roughly 300 to 400 files. Square-safe composition per section 3, item 5. Deliver as optimized WebP at two sizes in the repo or Supabase storage as owned assets.
3. **(Done.) Review sheet.** One contact-sheet page of every image at 100px for Jim to scan and reject outliers. Rejected ones regenerate.
4. **(Done.) Assignment.** In the nightly describe step, each event gets a subject (rules first from category and keywords, Haiku for the rest), a variant chosen by a stable hash of the event id so repeats are spread, and day or night by start time (night from one hour before sunset). Unknown subject falls back to the area image.
5. **(Moved to Wave 7, task 3.) Manual override (C6).** In the cockpit editor: change art subject or variant. No photo upload.
6. **Retire the photo machinery.** Remove the photo waterfall in `ingest/images.ts` (965 lines), `lib/visualAssignment.ts`, the relevance check, venue photo pools, the Images desk and its API routes, and the image backfill modes. Events and places no longer use photographs from any service. The full list of what goes is in 6.4.
7. **Remove Google images (section 3, item 24).** Follow 6.4 below. Do not build `/api/place-photo`.
8. **(Dropped.) Owned photographs (V16).** No photographs of any kind (section 3, item 25). Remove any upload path for photos that exists today.
9. **Guide maps (V17).** The two hand-drawn map components draw with color tokens, so they took the Soft terracotta colors automatically. Check both at 375px and fix any color that no longer reads. Do not redraw them.
10. **Event link previews use the painting.** Event, guide and shared-plan link previews show the event's S06 painting (day or night) under the dark scrim instead of the ocean-to-roof gradient, so a shared link looks like the site. Use the 1024 px file; keep `top`, `right`, `bottom` and `left` rather than `inset` (the preview renderer ignores `inset`).
11. **Retire the old logo code (section 3, item 25).** Delete the arch `Mark` and the unused `Wordmark` components and every import of them, and make sure nothing on the site, in emails or in link previews still draws the arch. The painted banner and painted pin are the only marks.

**Acceptance checks**

- Every published event resolves to an image file that exists. Zero external image hosts on event cards.
- No two adjacent cards in a list show the same file when a variant exists.
- An event starting at 8 PM shows the night version.
- Every published place shows its S06 art; none shows a Google, Wikimedia or Pexels photo.
- Storage contains no file derived from Google or the other photo services, and no published row holds a photo URL from them.
- A search of the code for `googleusercontent`, `places.googleapis.com/v1/places/*/media`, `photo_reference`, `refreshGoogleMediaUri` and `wikimedia` returns nothing outside `docs/`.
- `ingest/images.ts`, `lib/visualAssignment.ts` and the image backfill modes are gone, and nothing imports them.
- A shared event link's preview shows that event's painting.
- No component named `Mark` or `Wordmark` remains, and no page draws the arch.
- No screen, route or form accepts a photo upload.

### 6.4 Removing Google images (replaces the live photo plan)

**Jim's decision, December 4.** No Google images anywhere on the site, in emails or in link previews, and no photos from any other outside service. Every event and place uses S06 art, with no exceptions and no uploads (section 3, items 24 and 25). The earlier plan for a live, capped photo route on place pages is dropped.

**What exists today (December 4).** 50 published places show a stored Google photo and 17 a Wikimedia photo; 5 published events still carry a stored photo. 126 copied Google photos sit in storage under `edition-media/things-1200`. The database holds 470 `venue_photos` rows and 1,285 `image_cache` rows. The nightly job refreshes Google photo addresses for venues every night.

**Build, in this order**

1. **Show art first, everywhere.** Change every public picture slot to use the S06 art from `lib/art/pick.ts` and never read `photo_url`. Slots to change: `components/ui/Card.tsx` (`usePhoto`, `usePhotoFallback`), `components/explore/CascadeFeed.tsx`, `LeadDayRail.tsx`, `RockTile.tsx`, `ProgramsRow.tsx`, the place and venue pages, `app/s/[token]/SharedListView.tsx`, `app/p/[token]/SharedPlanView.tsx`, `lib/day/plan.ts`, the edition email and `/edition` pages, and `app/(app)/thing/[id]/opengraph-image.tsx` (which then always uses the painting, task 10). Ship this first so nothing on screen depends on the photo data before it is deleted.
2. **Stop fetching.** Remove from the nightly job: the venue photo address refresh (`refreshVenuePhotoServingUrls`, `refreshGoogleMediaUri`) and its block in `ingest/steps/publish.ts`; the image resolution in `ingest/steps/describe.ts` (`resolveImages`, Wikimedia search); `ingest/images.ts` and its test; `lib/edition/imageDiscovery.ts` and `lib/edition/imageHost.ts`; `ingest/audits/image_sanity_scan.ts`; `lib/photoSize.ts` and its test; `lib/venuePool.ts` and its test; `lib/imagesServer.ts`; the image modes in `ingest/modes.ts`; and the image backfill inputs in `.github/workflows/ingest.yml`. Remove `scripts/rehost_google_photos.mjs`.
3. **Remove the screens and routes.** Cockpit: the Images tab, `CatalogImagePicker`, the review `ImagePicker`, the edition `PickEditor` image controls. API routes: `app/api/admin/images/*` (auto-assign, auto-google, pool-build, prefetch), `app/api/admin/image-budget`, `app/api/admin/catalog/find-more-images`, `app/api/admin/catalog/photo`, `app/api/admin/catalog/venue-photos/fetch`, `app/api/admin/venues/photos/*`, `app/api/admin/editions/[id]/picks/[pickId]/find-more-images` and `.../image`, and `app/api/review/image-fetch`. Wave 7 later adds the one picture control that stays: change art subject or variant. No photo upload (item 25; corrected in Wave 4).
4. **Delete the stored copies (reviewed by Jim once, then run).** As separate statements in `docs/rebuild-dec-2026/ddl/wave-4-google-images-delete.sql`, with a count before each: the 126 files under `edition-media/things-1200`; every `venue_photos` row; every `image_cache` row; and on `things`, set `photo_url`, `photo_options` and any photo attribution to null on every row, then set `photo_source` to `motif`. Keep `place_id`. Keep the tables and columns themselves (standing rule 3: additive only); Wave 9 lists them as unused. Also delete the 4 unused email JPEGs in `edition-media/art/` (Jim said yes) and correct the CHANGELOG line "The old copies stay for emails already sent".
5. **Keep the text-only Google calls.** `ingest/venueData.ts` (opening hours) and `ingest/adapters/googlePlaces.ts` (closed-business check) stay. Restrict `GOOGLE_PLACES_KEY` at Google Cloud to the Places API, and confirm both calls ask only for their text fields (`regularOpeningHours`, `businessStatus`) and never for `photos`. Their spending check keeps using the `image_spend` table; Wave 9 notes that in the environment list rather than renaming it.
6. **Canon note.** Add one line to the CHANGELOG and, at Wave 9, to `CLAUDE.md`: "Every picture is S06 art. No photographs, no uploads, no outside photo service."

**Acceptance checks:** the image checks listed at the end of Wave 4; the nightly log has no images or venue-refresh lines; `/admin/images` returns 404; the delete statements report zero rows on a second run.

### Wave 5 · Digest

**Status, December 4.** Built and live in #29. Drafting runs Wednesday at 19:43 UTC and the send is the Vercel cron Thursday at 15:00 UTC. Sending is behind `app_settings.edition_sending`, which is off, so editions are held and only Jim gets the preview. Editions through December 31 in the old table are held placeholders. Open: `RESEND_WEBHOOK_SECRET` is not set in production (Wave 4, R3), so task 12's counters cannot move yet. **Gate D** is the next decision: once Jim replies "approve Gate D", set `edition_sending.enabled` to true and confirm the next Thursday send.

**Scope:** E1 to E11, R09, N02, N04, N05, E12 (no change).

**Tasks**

1. **Schedule (E2).** One edition, Thursday 07:00 Pacific, covering Friday through Sunday. Draft Wednesday 17:00 Pacific. Remove the Sunday edition, its copy pools and the week-ahead type from the send path. Drafting runs on the GitHub schedule (Wednesday, set so it finishes by 17:00 Pacific) and sending stays on Vercel cron.
2. **Selection (E3, N02).** Rules build a shortlist of twenty from the Wave 2 quality score, after removing: classes, meetings, weekly programs, holiday notices, anything without a venue, anything without art, anything already led in the last 12 editions. A Sonnet editor call picks the lead and three more from the twenty against the written test "would a local text this to a friend?" and returns ids only. If the call fails, use the top four by score. A pin (C6) overrides the lead.
3. **Layout (E1, E6, E7).** Subject and preheader, a small brand header, the count ("86 things happening this weekend"), the best four as cards with art, then Friday, Saturday and Sunday each with its count and up to six one-line rows and "See all N on Saturday", linking to the weekend page. Built on the Wave 3 tokens with email-safe fallbacks. Must render without sideways scroll at 375px.
4. **Words (E5).** Subject: lead title at venue, "and N more this weekend". Preheader: the three day counts. No greeting, no rotating phrases. Each pick: when, where, price, and one sentence only if it passes the X8 check.
5. **Checks before sending (E4).** All must pass: intake ran successfully in the last 36 hours; every pick starts in the future, has a working link (checked by request) and art; the lead passes the E3 rules; at least 15 events in the window. If only the count fails, send a shorter edition whose first line says it is a quiet weekend. If the intake check or the lead check fails, do not send, mark the edition held, and alert.
6. **Footer (E12).** Unchanged address. One-tap unsubscribe stays.
7. **Weekend page (E9 A, T7).** `/weekend` becomes "This weekend in Santa Barbara": the same list as the email, refreshed with it and nightly, with the signup block. Every email line links here or to the event.
8. **Ask on first save (E9 B).** After a visitor's first save, show one dismissible line: "Want the weekend sent to you on Thursdays?" Never show it twice on a device.
9. **Share link (E9 C).** Each edition has a public page at `/edition/[date]` with a subscribe button, linked from the email as "Share this".
10. **First email (E10).** On confirmation, send the current edition immediately if one was sent in the last 6 days; otherwise the confirmation says when the next one arrives.
11. **Signup placements (E8).** Confirm the Wave 3 placements are live: in the feed after the first few events, and at the end of every event and guide page.
12. **Measure (E11, N05).** Open and click tracking are on at Resend. The cause of the zeros was the Resend webhook: disabled and pointed at the bare domain. On December 2 it was re-pointed to `https://www.sbdaymaker.com/api/webhooks/resend` and enabled. Confirm `app/api/webhooks/resend/route.ts` verifies with `RESEND_WEBHOOK_SECRET` and counts events by edition, send one test, and check the counters move. Then add readers, opened, clicked and most-clicked event to the Monday note.
13. **Sample page (N04, R09).** `/digest/sample` shows the latest sent edition's public page, future events only, and fits a phone.
14. **Remove what is no longer needed.** The per-pick editor, swap picker, image editor and their API routes go in Wave 7. The image re-hosting step for Google photos goes now.

**Acceptance checks**

- A dry run with the intake marked stale does not send and raises an alert.
- A dry run with 9 events sends the short edition wording.
- No pick in a test edition is a class, meeting or weekly program.
- The HTML passes at 375px in a mail preview and in the public edition page.
- A new confirmed subscriber receives the current edition within a minute.

**Gate D.**

### Wave 6 · Search pages and collections

**Status, December 4.** Done in #30; the sitemap lists 266 addresses, and Jim finished Search Console (task 5). Optional: the five-event check in task 4 (Claude can do it in the browser pane if asked).

**Scope:** T7, G7, and the search side of R06.

**Tasks**

1. Lasting pages built from the same feed, each with its own title, description, structured data and crawlable list: `/tonight`, `/weekend`, `/live-music`, `/free`, `/family`, one per area (8), one per venue (from Wave 3). Collections "Free this week", "Family this weekend" and "Live music tonight" are these pages with their headings.
2. Each page states its count and date range in plain text near the top, in the V9 voice.
3. Add all of them to the sitemap with sensible change frequency. Past events leave the sitemap; their pages stay and say the event has passed, with a link to the venue page.
4. Item-list structured data on list pages. Verify event structured data with Google's testing tool for five events.
5. **Search Console (owner action, about three minutes, or Claude does it if Jim is signed in to Cloudflare in the browser pane).** In Cloudflare: sbdaymaker.com, DNS, Records, Add record. Type TXT, Name `@`, Content `google-site-verification=-UDHeRZofBVJ3lsSvu5ORN5DGvHaJxPrDPGz04duDtw`, Save. Then in Search Console press Verify, open Sitemaps, and submit `https://www.sbdaymaker.com/sitemap.xml`.

**Acceptance checks:** every new page returns 200, has a unique title, and lists at least the events its filter implies; the sitemap count rises from 86 to the new total; no page targets the same phrase as another.

### Wave 7 · Cockpit

**Scope:** C1, C2, C4, C5, C6, C7, N11 (moot after rebuild).

**Tasks**

1. **One screen (C1, C5).** `/admin` opens on a single status block: green "All clear", amber "N things need you", or red. Under it: the "Needs you" items, each with one or two buttons; a search box; then six health lines: nightly intake (date, time, sources), what is live (next 7 days against target), sources (working, paused, silent), the Thursday email (last sent, opened), the site (errors, uptime), guides (stops checked). Each line has a colored dot, a number and one sentence. It must never show green when the last run is older than 36 hours.
2. **Needs you (C2).** Only these create an item or an alert: intake missed a night or volume collapsed; site down or erroring; an edition held or sent short; a visitor flag; a guide stop that looks closed; a new subscriber (alert only, no item). Each item's buttons act in one tap (for example "Fix the time" opens the editor on that event, "Dismiss" closes it).
3. **Search and edit (C6).** Search finds any event, place or venue. The editor allows: hide or unpublish; edit title, time or venue; change art subject or variant; pin as the lead for its day. No photo upload. Every change has an Undo for 10 seconds and is written to the audit log.
4. **Sources (C6).** A simple list reachable from the sources health line: name, last result, pause or resume.
5. **Edition (C7).** A preview of the next edition, when it sends, which checks it passed, and one Hold button. Show the state of `app_settings.edition_sending` in plain words ("Sending is on" or "Sending is off until you approve") with one button to change it. Holding raises nothing; releasing after the send time sends immediately after re-running the checks.
6. **Phone first (C4).** One column, large targets, no keyboard shortcuts, new look.
7. **Run both for seven days**, old tabs still reachable by address. Then **Gate E**, then delete the nine old tabs (today: catalog, coverage, edition-draft, flags, heroes, images, review, today, venues): Queue, Coverage and its three sub-screens, Hero plan, Images, Venues, Flags (folded into Needs you), the full edition editor, and their API routes and styles. This removes most of the roughly 12,800 lines of cockpit code.

**Acceptance checks**

- At 375px nothing scrolls sideways and every button is at least 44px tall.
- With the intake stopped for 36 hours in a test environment, the status is red.
- Hiding an event removes it from the public site within the cache window and Undo restores it.
- A visitor flag appears as an item within a minute and resolves in one tap.

### Wave 8 · Guides

**Scope:** G1 to G5, G8, E8 on guide pages.

**Platform tasks (once)**

1. **Live strip (G5).** Near the top of each area guide: "Happening this week in the Funk Zone", three upcoming events in that area, a link to the area page. Hidden when empty. Replaces the small toggle.
2. **Stay true (G4).** Weekly job: for every guide stop, confirm the linked place still exists and is published and that its website answers. On failure, mark the stop "check before you go" on the page and raise the C2 alert. Show the refreshed date. A re-read is due six months after each guide's refreshed date; the Monday note says when one is due.
3. **Remove the passport (G8).** Delete the stamp slot, passport bar and related code and content fields from pages. Leave database columns in place.
4. **Guide template.** Turn the two existing guides into a reusable structure so a new guide is content plus, for area guides, one map component: title, kicker, intro, chapters, stops, "the take", asides, "know before you go". Situation guides use the same structure without a map (G3).
5. **Index.** The Guides tab lists area guides and situation guides as cards in the new look, each with its S06 painting.
6. **Guide page restyle (from Wave 3, item 13).** Bring the guide and discover pages onto the card, type and spacing rules of Wave 3. Colors already follow the tokens. Passport code to remove in task 3 lives in `components/discover/GuideWalkSection.tsx`, `lib/guides.ts` and the discover page.

**Per guide (six times, in the G1 order), per G2**

1. Claude Code sends Jim a brief of about ten short questions (who it is for, the three things he would insist on, places to leave out, parking and budget truths, one local habit).
2. Claude Code researches, drafts in the existing voice (study the Funk Zone guide: specific, opinionated, short), links every stop to a published place (adding places through the normal intake where missing), draws the map for area guides in the existing hand-drawn style, and builds the page.
3. **Gate F:** one preview link. Jim approves or sends notes once. Publish.

Rules for guide writing: no em dashes; every factual claim (hours, prices, closures) checked against the place's own site on the day of writing; no invented details; date the "know before you go" notes.

**Acceptance checks:** each guide has every stop linked to a live place; the weekly check runs and reports; area guides show the live strip when events exist.

### Wave 9 · Close out

1. **Dead code (T10).** Remove everything listed as dead: old pipeline duplicates (`lib/pipeline.ts`, `lib/enrich.ts`), retired planner pieces, unused saved-plan screens, the duplicate login page, and any file left unreferenced by Waves 3, 4, 5 and 7.
2. **Canon.** Update `Core Project Files/CLAUDE.md` to v12: new look tokens, one publish path, no review queue, the digest rules, the Google photo rule, the cockpit's single screen, and the removal of been-marking and the passport. Mark superseded docs as stale in one index file rather than editing each.
3. **Environment variables.** Remove variables no longer read (photo services, retired modes). List what remains with one line each.
4. **Brand leftovers.** The old logo code is gone in Wave 4. Check the older code-drawn SVG illustrations against the Soft terracotta colors and recolor or remove them. Confirm every hand-written color in the seven files listed in section 3, item 18 matches the tokens.
5. **Production log follow-ups.** Done in Wave 4 (the CHANGELOG correction and the 4 email pictures). Nothing left.
6. **Final report.** One page: lines of code before and after, monthly cost, weekly events against target, subscribers, return-visit rate, and anything deferred.

---

## 7. Owner actions in one list

| When | Action | Status (Dec 4) |
|---|---|---|
| Wave 0 | Accounts, backups, two-factor, branch protection | Done |
| Gate A | Alert email, two-factor | Done |
| Gate B | Approve art style | Done (S06 chosen) |
| Gate C | Approve the new look | Done |
| **Now, before Wave 4** | Create the GitHub token and add it to Vercel as `GITHUB_DISPATCH_TOKEN` (Wave 4, R1). About three minutes | **Open, critical** |
| **Now** | Copy the Resend webhook signing secret into Vercel as `RESEND_WEBHOOK_SECRET` (Wave 4, R3). About two minutes | **Open** |
| **Gate D** | Read the Wednesday preview and reply "approve Gate D" | **Open** |
| Wave 6 | Add the DNS record in Cloudflare, Verify, submit the sitemap | Done |
| Wave 6 | Five event links in Google's Rich Results Test (or ask Claude to) | Optional |
| Wave 4 | Read once and OK the statements that delete all stored Google and other outside photos (6.4, step 4) | Next session |
| Any time | 4 unused email pictures, larger originals, logo | Answered December 4 (section 3, item 25) |
| Optional | `CRON_SECRET` in GitHub (Wave 2, task B) | Open |
| Gate E | Approve deleting the old cockpit screens | After seven days on the new screen (about December 12) |
| Gate F, six times | Answer a ten-question brief and review one preview per guide | Wave 8 |

---|---|
| Wave 0 | Done December 2 |
| Wave 1 start | Nothing. Claude Code copies the updated spec from Downloads itself |
| Each wave | Paste that wave's SQL into the Supabase SQL editor (one paste per wave) |
| Gate A | Confirm the alert email arrived, enroll two-factor with your phone (two minutes), optionally add the UptimeRobot monitor |
| Gate B | Approve six art samples |
| Wave 4 | Scan the contact sheet and reject outliers; review the Google photo delete statements |
| Gate C | Approve the new look on a preview link |
| Gate D | Approve the first rebuilt edition, sent to you only |
| Wave 6 | Add one DNS record in Cloudflare and submit the sitemap (three minutes) |
| Gate E | Approve deleting the old cockpit screens |
| Gate F, six times | Answer a ten-question brief and review one preview per guide |

---

## 8. Cost

| Item | Monthly | Note |
|---|---|---|
| Vercel, Supabase (Free plan) | existing | unchanged. Supabase Pro ($25 a month list price) is optional for paid backups |
| AI in the nightly job and weekly editor | a few dollars at most | was about $0.10 a week; wider funnel and second checks raise it |
| Google Places text lookups (hours, closed check) | about $0 | existing, within the free level; Google photos are no longer used |
| Error capture, uptime | $0 | in-app capture; UptimeRobot free tier if Jim adds it |
| Resend | existing | unchanged at this list size |
| Illustrated art | one time, about $83 spent | first set about $32 (replaced), style and color rounds $22.92, S06 set $28.14. Closed; any new art stops and asks first |

Removed costs: every photo service call (Google, Wikimedia, Pexels), including the nightly Google photo refresh.

---

## 9. Sources for the Google photo rule (no longer needed)

Section 6.4 no longer builds anything on Google photos, so these terms no longer apply to the site. Google's rule against storing its content is one more reason the stored copies are deleted in 6.4, step 4.

- Places API policies: https://developers.google.com/maps/documentation/places/web-service/policies

---

## 10. Kickoff prompts for Claude Code

Paste one at the start of each session.

**Wave 4 (next), reliability fixes and images**
> First, if `~/Downloads/SBDaymaker_Rebuild_Build_Spec.md` has a higher version than `docs/rebuild-dec-2026/00_BUILD_SPEC.md`, copy it over and commit it. Then read `Core Project Files/CLAUDE.md`, `docs/rebuild-dec-2026/00_BUILD_SPEC.md` (start with section 0) and `docs/rebuild-dec-2026/CHANGELOG.md`. Build Wave 4: R1 first (give me the token steps before any code and wait until I say the token is in Vercel), then R2, R3, R4, then tasks 6 to 11 and section 6.4, which removes every Google image and every photo from the site (art for every event and place, no uploads, do not build /api/place-photo). My answers to the open questions are in section 3, item 25. Follow the standing rules in section 1. Show me the wave's SQL and the photo delete statements once. Run every acceptance check yourself and report pass or fail for each.

**Gate D (any time a Wednesday preview has arrived)**
> Read section 0 and Wave 5 of `docs/rebuild-dec-2026/00_BUILD_SPEC.md`. I approve Gate D. Show me the latest held edition's check results, then set `app_settings.edition_sending.enabled` to true and confirm when the next Thursday send will go out.

**Waves 7 to 9**
> Read `Core Project Files/CLAUDE.md`, `docs/rebuild-dec-2026/00_BUILD_SPEC.md` and `docs/rebuild-dec-2026/CHANGELOG.md`. Build Wave N as specified. Follow the standing rules in section 1. Show me the wave's SQL once. Run every acceptance check yourself and report pass or fail for each. Stop only at the gate named for this wave.

**Each guide (Wave 8)**
> Read the spec's Wave 8. Do tasks 1 to 6 once before the first guide. Start the next guide in the G1 order. Send me the ten-question brief first, then build to a preview link and stop at Gate F.

---

## 11. Out of scope

- Revenue of any kind: sponsor slots, featured placements, billing.
- Accounts or sign-in for visitors.
- A planner that generates days.
- Dark mode and a desktop-specific layout.
- A paid relay for blocked sites, and paid event search services.
- A Sunday or daily email.
- Personalised emails by interest.
- New native apps.

---

## Appendix A · Art subjects (I3)

**Music (7):** band or rock; jazz or blues; classical; acoustic or folk; DJ or dance; Latin or world; open mic or karaoke.
**Stage and screen (5):** theater; comedy; dance; film; talk or author.
**Art (4):** gallery opening; art walk or studio; workshop or class; museum.
**Food and drink (6):** wine; beer; cocktails; dinner or chef; farmers market; food festival.
**Outdoors (7):** hike; beach; on the water; run or ride; garden or nature walk; wildlife or whales; sunset or stargazing.
**Family and learning (4):** storytime or kids; family festival; library or class; science.
**Community (5):** festival or parade; makers market; holiday or seasonal; benefit or gala; volunteer.
**Wellness (2):** yoga or fitness; sound bath or meditation.
**Sports and games (3):** spectator sports; rec sports; trivia or game night.
**Area fallbacks (8):** one per public area.

Three to six variants for the busiest subjects (band, wine, beer, farmers market, theater, gallery, hike, beach, storytime, library or class).

## Appendix B · Art style (V4): replaced by S06 Mission fresco

> **Replaced, December 4, 2026.** Jim chose a new style, S06 Mission fresco, after the style and color rounds, and the live set in `public/art` is now the S06 set (182 pictures, same names). Its prompts, rules, checks and record of every try are on the branch `claude/sb-daymaker-logo-brief-j0pyf8` under `docs/rebuild-dec-2026/s06-full-set/`. The lock below is kept as history.

**Style lock (prepend to every request):**
> Flat-shaded editorial illustration with a light gouache texture. Limited palette: deep Pacific blue, navy, warm white, sun gold and roof-tile red. Santa Barbara coastal setting. Simple shapes and generous empty space. Subject centered and readable at thumbnail size. Square image. No faces, no text, no lettering, no logos, no borders, no watermark.

**Lighting suffix:** day version adds "late-afternoon light"; night version adds "after dark, deep navy sky, warm lamplight, a few stars".

**The six test subjects**
1. Live music: an electric guitar leaning on a stool on a small stage, string lights above, a palm visible through a window.
2. Farmers market: a striped awning over crates of citrus and avocados on a sunlit street with white walls and red tile roofs.
3. On the water: a small sailboat leaving the harbor with the mountains behind and one pelican in the sky.
4. Wine tasting: two glasses and a bottle on a patio table with bougainvillea on a white wall.
5. Theater: a red curtain parting on an empty stage with one spotlight.
6. Hike: a dirt trail through chaparral toward a ridge with the ocean beyond.

Reject any image with a face, lettering, a logo, a visible mark in a corner, or a palette outside the five colors.
