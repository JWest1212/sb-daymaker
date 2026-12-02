-- SB Daymaker rebuild · Wave 1 · Restore and trust
-- Paste this whole file once into Supabase: SQL Editor, New query, Run.
-- Additive only: new tables, one new column, one new status value, settings on
-- three functions, and data updates named in the spec. Nothing is dropped or
-- renamed. Safe to run twice.
--
-- The separate file wave-1-cleanup.sql deletes the September test data. Run it
-- only after you say yes to it (spec Wave 1, task 11).

-- 1. Email form limits (task 13, T5) ----------------------------------------
-- One row per (address or visitor) per hour. Only hashes are stored, never an
-- address or an IP. Rows older than a day are removed on every call.
create table if not exists public.email_rate_limits (
  kind         text        not null check (kind in ('address', 'visitor')),
  key_hash     text        not null,
  window_start timestamptz not null,
  count        integer     not null default 0,
  primary key (kind, key_hash, window_start)
);
alter table public.email_rate_limits enable row level security;

create or replace function public.email_rate_limit_hit(p_kind text, p_key_hash text, p_limit integer)
returns boolean
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  insert into public.email_rate_limits (kind, key_hash, window_start, count)
  values (p_kind, p_key_hash, date_trunc('hour', now()), 1)
  on conflict (kind, key_hash, window_start)
    do update set count = public.email_rate_limits.count + 1
  returning count into v_count;
  delete from public.email_rate_limits where window_start < now() - interval '1 day';
  return v_count <= p_limit;
end;
$$;
revoke execute on function public.email_rate_limit_hit(text, text, integer) from public, anon, authenticated;
grant execute on function public.email_rate_limit_hit(text, text, integer) to service_role;

-- 2. Alert log (tasks 2, 3, 12, D6) ------------------------------------------
-- One row per alert sent. The primary key is what makes "one alert per
-- condition per day" hold.
create table if not exists public.alert_log (
  condition text        not null,
  day       date        not null,
  sent_at   timestamptz not null default now(),
  detail    jsonb,
  primary key (condition, day)
);
alter table public.alert_log enable row level security;

-- 3. Error log (task 12, T2) -------------------------------------------------
-- Server and page errors captured inside the app. No visitor data: the page
-- path, the message and a short stack only.
create table if not exists public.error_log (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind       text        not null check (kind in ('server', 'client')),
  path       text,
  method     text,
  message    text        not null,
  digest     text,
  stack      text
);
create index if not exists error_log_created_at_idx on public.error_log (created_at desc);
alter table public.error_log enable row level security;

-- 4. Subscriber reminder and expiry (task 11, N07) ---------------------------
-- reminded_at records the one reminder; 'expired' marks a signup never
-- confirmed within 14 days. The nightly housekeeping sets both.
alter table public.subscribers add column if not exists reminded_at timestamptz;
alter type public.subscriber_status add value if not exists 'expired';

-- Signing up again after expiring starts a fresh 14 days, the same as after
-- unsubscribing. An expired confirm link no longer confirms.
create or replace function public.subscribe_email(p_email citext)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_status subscriber_status;
  v_confirm uuid;
  v_unsub uuid;
begin
  if p_email is null or position('@' in p_email::text) = 0 then
    raise exception 'invalid email';
  end if;

  select status, confirm_token, unsubscribe_token
    into v_status, v_confirm, v_unsub
    from subscribers where email = p_email;

  if not found then
    insert into subscribers (email, status, consented_at)
    values (p_email, 'pending', now())
    returning status, confirm_token, unsubscribe_token
      into v_status, v_confirm, v_unsub;
  elsif v_status::text in ('unsubscribed', 'expired') then
    update subscribers set status = 'pending', consented_at = now(), reminded_at = null
      where email = p_email
      returning status, confirm_token, unsubscribe_token
        into v_status, v_confirm, v_unsub;
  end if;

  return jsonb_build_object(
    'status', v_status, 'confirm_token', v_confirm, 'unsubscribe_token', v_unsub
  );
end;
$$;

create or replace function public.confirm_subscription(p_token uuid)
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update subscribers
    set status = 'confirmed', confirmed_at = coalesce(confirmed_at, now())
    where confirm_token = p_token and status::text not in ('unsubscribed', 'expired');
  return found;
end;
$$;

-- 5. Sources (tasks 4 and 9, R03, R13) ---------------------------------------
-- Retire the hand-built readers that have never returned a single listing and
-- will not be rebuilt as hand-built readers. Their venues come back through
-- the AI reader or the community calendars in Wave 2.
update public.sources
   set status = 'retired',
       notes = coalesce(notes || E'\n', '') || 'Retired 2026-12 (rebuild Wave 1): never returned a listing.',
       updated_at = now()
 where key in ('alcazar', 'allevents', 'carpinteriaCivic', 'coastalView', 'goletaCivic', 'moxi', 'sbcountyArts')
   and status <> 'retired';

-- Every other source the old rule paused goes back to active (19 sources,
-- including Granada, Eventbrite and UCSB, which Wave 2 rebuilds).
update public.sources
   set status = 'active', consecutive_empty = 0, updated_at = now()
 where status = 'paused';

-- 6. Security housekeeping (task 16, R15) ------------------------------------
-- The three functions the Supabase advisor flags for a mutable search path.
alter function public.set_updated_at() set search_path = public, pg_temp;
alter function public.increment_edition_open(uuid) set search_path = public, pg_temp;
alter function public.increment_edition_click(uuid) set search_path = public, pg_temp;

-- 7. Weekly backup bucket (task 18) ------------------------------------------
-- Private: no public URL, readable only with the service key.
insert into storage.buckets (id, name, public)
values ('backups', 'backups', false)
on conflict (id) do nothing;

-- 8. Small repairs (task 11, N03, N12) ---------------------------------------
-- Edition drafts whose date has passed are marked skipped (the nightly
-- housekeeping does the same from now on).
update public.editions
   set status = 'skipped', skip_reason = 'Expired: the edition date passed before it was sent.'
 where status = 'draft' and edition_date < current_date;

-- Farmers markets waiting in the queue. The Friday Montecito market is new and
-- already has its weekly schedule (Friday 8:00 to 11:15 AM), so it publishes.
-- The other three repeat markets that are already published, so they are
-- archived and pointed at the published row (reversible from the cockpit).
update public.things set status = 'published', updated_at = now()
 where id = 'dfa5ca18-9c57-562e-acb6-887b98f3faaa' and status = 'needs_review';

update public.things t
   set status = 'archived', merged_into = m.survivor, updated_at = now()
  from (values
    ('5988ccee-c08c-589d-81f0-8df653dbe053'::uuid, '4ec0e11e-0578-5e12-a685-081d095a2262'::uuid),
    ('cad4306d-5b80-5a06-a50d-cb4ac7f55d6e'::uuid, '47186eee-86be-5255-86d4-6d4cc80b8b3f'::uuid),
    ('cedbfa81-f7ed-5daf-b1e3-dd000f994f20'::uuid, '41021006-d22c-5c70-b377-0829f4fa73ef'::uuid)
  ) as m(dupe, survivor)
 where t.id = m.dupe and t.status = 'needs_review';

-- The published Carpinteria market's blurb names the wrong day (it is a
-- Thursday market).
update public.things
   set blurb = 'Carpinteria Farmers'' Market on Thursday afternoon. Real produce, real people, Linden Avenue.',
       updated_at = now()
 where id = '47186eee-86be-5255-86d4-6d4cc80b8b3f' and blurb ilike '%Saturday%';

insert into public.audit_log (entity_type, entity_id, action, actor, payload)
select 'thing', x.id, x.action, 'rule', jsonb_build_object('rule', 'rebuild_wave_1_farmers_markets')
  from (values
    ('dfa5ca18-9c57-562e-acb6-887b98f3faaa'::uuid, 'approve'),
    ('5988ccee-c08c-589d-81f0-8df653dbe053'::uuid, 'dedupe_merge'),
    ('cad4306d-5b80-5a06-a50d-cb4ac7f55d6e'::uuid, 'dedupe_merge'),
    ('cedbfa81-f7ed-5daf-b1e3-dd000f994f20'::uuid, 'dedupe_merge')
  ) as x(id, action)
  join public.things t
    on t.id = x.id
   and ((x.action = 'approve' and t.status = 'published')
     or (x.action = 'dedupe_merge' and t.status = 'archived'))
 where not exists (
   select 1 from public.audit_log a
    where a.entity_id = x.id and a.payload->>'rule' = 'rebuild_wave_1_farmers_markets'
 );
