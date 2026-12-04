-- docs/rebuild-dec-2026/ddl/wave-7.sql
--
-- Rebuild Wave 7 · Cockpit.
--
-- Additive only: two new columns on things, one small new table and one new
-- read policy. Nothing dropped, renamed or changed in type. No rows deleted.
--
-- Applied by Claude through the Supabase tools (standing approval, Dec 3),
-- before the code that reads it is merged: the new columns are null and the
-- new table is empty until the new cockpit writes to them.

-- 1. Hide from the site (C6). Set when Jim hides an event in the cockpit; the
--    row also moves to status 'draft', which every public read already leaves
--    out. The nightly rescue step (ingest/steps/publish.ts) republishes held
--    drafts from trusted sources, so it skips any row with hidden_at set: a
--    hidden event stays hidden until Jim shows it again.
alter table public.things add column if not exists hidden_at timestamptz;

-- 2. Choose the picture by hand (C6, section 3 item 11). One variant of the
--    illustrated set ("band-3", a key in public/art/manifest.json). Null means
--    the rules in lib/art/pick.ts choose, as today. Day or night lighting still
--    follows the start time.
alter table public.things add column if not exists art_variant text;

-- 3. "Needs you" items Jim dismissed (C2). One row per item key, for example
--    "volume_collapse@2026-12-04" or "site_errors@2026-12-04T15". Service
--    role only: RLS on, no policy, so the public key reads nothing.
create table if not exists public.cockpit_dismissals (
  key          text primary key,
  dismissed_at timestamptz not null default now()
);
alter table public.cockpit_dismissals enable row level security;

-- 4. Pin the lead for a day (C6, section 3 item 10). A pin now means the event
--    sits first in its day's list on the site, so the public site reads
--    hero_pins. A pin is a date and an event id, nothing private. RLS stays on;
--    this adds read access only.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'hero_pins' and policyname = 'public_read_hero_pins'
  ) then
    create policy public_read_hero_pins on public.hero_pins for select using (true);
  end if;
end $$;
