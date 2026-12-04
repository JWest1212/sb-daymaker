-- SB Daymaker rebuild · Wave 5 · Digest
-- Applied by Claude through the Supabase tools (Jim approved running wave SQL,
-- December 3, 2026, and again for this session on December 4). Safe to run twice.
-- Additive only: three new tables, four new columns, one new function, one
-- settings row. Nothing is dropped, renamed or changed.

-- 1. The send switch (Gate D) -------------------------------------------------
-- The Thursday email goes to the list only while this says enabled. It starts
-- off and stays off until Jim approves the first rebuilt edition (Gate D). Only
-- the server reads it: row level security is on and there is no public policy.
create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;

insert into public.app_settings (key, value)
values ('edition_sending', '{"enabled": false, "note": "Off until Jim approves Gate D (Rebuild Wave 5)."}')
on conflict (key) do nothing;

-- 2. What each edition said and what it was checked against (tasks 5, 7, 9, 13)
-- content: the edition as built (count, the best four, the three days), kept
--   so /edition/[date] and /digest/sample show exactly what went out.
-- checks: the results of the checks before sending (E4), listed for Jim.
-- preview_sent_at: when a preview went to Jim only (Gate D, later the edition
--   desk).
alter table public.editions
  add column if not exists content jsonb,
  add column if not exists checks jsonb,
  add column if not exists preview_sent_at timestamptz;

-- 3. Readers, opened, clicked, most-clicked event (task 12, E11) ---------------
-- Resend reports each open and click. Opened and clicked count people, not
-- events: one row per edition, reader and kind. The reader is a one-way hash
-- of the address, never the address itself. Server only (no public policy).
create table if not exists public.edition_reader_events (
  edition_id uuid not null references public.editions (id) on delete cascade,
  reader     text not null,
  kind       text not null check (kind in ('opened', 'clicked')),
  first_at   timestamptz not null default now(),
  primary key (edition_id, reader, kind)
);
alter table public.edition_reader_events enable row level security;

-- Resend reports each click with the link. One row per edition and link.
create table if not exists public.edition_link_clicks (
  edition_id uuid not null references public.editions (id) on delete cascade,
  link       text not null,
  clicks     integer not null default 0,
  primary key (edition_id, link)
);
alter table public.edition_link_clicks enable row level security;

create or replace function public.increment_edition_link_click(p_edition_id uuid, p_link text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.edition_link_clicks (edition_id, link, clicks)
  values (p_edition_id, left(p_link, 500), 1)
  on conflict (edition_id, link)
  do update set clicks = public.edition_link_clicks.clicks + 1;
$$;
revoke all on function public.increment_edition_link_click(uuid, text) from public, anon, authenticated;
grant execute on function public.increment_edition_link_click(uuid, text) to service_role;

-- 4. The first email (task 10, E10) -------------------------------------------
-- When a new subscriber was sent the current edition on confirming, so a
-- second tap on the confirm link never sends it again.
alter table public.subscribers
  add column if not exists welcome_edition_at timestamptz;
