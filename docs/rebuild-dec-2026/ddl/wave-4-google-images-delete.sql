-- SB Daymaker rebuild · Wave 4 · Section 6.4, step 4 · Delete the stored photos
--
-- Jim's decision, December 4: no Google photos and no photos from any other
-- outside service, anywhere. Every event and place shows its S06 art. The site
-- stopped reading these fields in the Wave 4 pull request, so nothing on screen
-- changes when they are cleared.
--
-- Run AFTER the Wave 4 pull request is live. Paste the whole file once into
-- Supabase: SQL Editor, New query, Run. Each delete has a count before it.
-- Running it a second time reports 0 rows everywhere.
--
-- Kept, on purpose (standing rule 3, additive only): the venue_photos and
-- image_cache tables, the photo columns on things, and things.place_id (the
-- text-only Google lookups for opening hours and closed places still use it).
-- Wave 9 lists the empty tables and columns as unused.
--
-- The files themselves are not in this file. Supabase refuses SQL deletes on
-- storage.objects, so they go through the Storage API instead: GitHub, Actions,
-- nightly-ingest, Run workflow, "stored photos" = dry-run, then delete
-- (ingest/storedPhotos.ts). That removes (section 5 below adds two folders):
--   126 files under edition-media/things-1200 (copied Google photos)
--   4 unused email JPEGs in edition-media/art/: acoustic-1-night-wide.jpg,
--     dance-1-night-square.jpg, festival-parade-1-day-square.jpg,
--     holiday-1-night-square.jpg
-- The edition email's own S06 copies in edition-media/art/s06/ are not touched.
-- The two counts below show what is left in storage (read only).

-- 0. Storage, read only: should read 0 and 0 once the workflow has run --------
select count(*) as things_1200_files_left
from storage.objects
where bucket_id = 'edition-media' and name like 'things-1200/%';

select count(*) as unused_email_jpegs_left
from storage.objects
where bucket_id = 'edition-media'
  and name in ('art/acoustic-1-night-wide.jpg', 'art/dance-1-night-square.jpg',
               'art/festival-parade-1-day-square.jpg', 'art/holiday-1-night-square.jpg');

-- 1. Venue photo pools (470 rows on December 4) --------------------------------
select count(*) as venue_photos_before from public.venue_photos;
delete from public.venue_photos;

-- 2. Image lookup cache (1,285 rows on December 4) -----------------------------
select count(*) as image_cache_before from public.image_cache;
delete from public.image_cache;

-- 3. Photo fields on things (2,506 rows to clear on December 4, 1,188 of them --
--    with a stored photo address). place_id stays.
--    The updated-at trigger is paused for this one statement, so clearing a
--    field nobody sees does not tell search engines that 2,500 pages changed.
select count(*) as things_to_clear_before
from public.things
where photo_url is not null
   or photo_attribution is not null
   or photo_options <> '[]'::jsonb
   or photo_source <> 'motif'
   or visual_kind is distinct from 'motif';

begin;
alter table public.things disable trigger trg_things_updated;
update public.things
set photo_url = null,
    photo_options = '[]'::jsonb,
    photo_attribution = null,
    photo_source = 'motif',
    visual_kind = 'motif'
where photo_url is not null
   or photo_attribution is not null
   or photo_options <> '[]'::jsonb
   or photo_source <> 'motif'
   or visual_kind is distinct from 'motif';
alter table public.things enable trigger trg_things_updated;
commit;

-- 4. After: every count should read 0 -----------------------------------------
select
  (select count(*) from public.venue_photos) as venue_photos_after,
  (select count(*) from public.image_cache)  as image_cache_after,
  (select count(*) from public.things
    where photo_url is not null or photo_attribution is not null
       or photo_options <> '[]'::jsonb or photo_source <> 'motif'
       or visual_kind is distinct from 'motif') as things_still_with_photo_fields,
  (select count(*) from public.things where place_id is not null) as things_keeping_place_id;

-- 5. Added December 5, Jim's yes: the old email photo links ------------------
-- The workflow's "stored photos" delete now also empties edition-media/things
-- (135 Google photos a July script copied) and edition-media/sources (79
-- photos the old email pipeline copied from Google, Pexels and Wikimedia).
-- Pictures in emails sent before Wave 5 go blank; nothing on the site reads
-- them. This clears the pick records that still point at those files or at
-- outside photo links. Links to the S06 email art (edition-media/art/s06/)
-- stay.
select count(*) as pick_photo_links_before
from public.edition_picks
where (cached_image_url is not null and cached_image_url not like '%/edition-media/art/s06/%')
   or override_image_url is not null;

update public.edition_picks
set cached_image_url = null
where cached_image_url is not null and cached_image_url not like '%/edition-media/art/s06/%';

update public.edition_picks
set override_image_url = null
where override_image_url is not null;

select
  (select count(*) from public.edition_picks
    where (cached_image_url is not null and cached_image_url not like '%/edition-media/art/s06/%')
       or override_image_url is not null) as pick_photo_links_after,
  (select count(*) from storage.objects
    where bucket_id = 'edition-media'
      and split_part(name, '/', 1) in ('things-1200', 'things', 'sources')) as copied_photo_files_left;
