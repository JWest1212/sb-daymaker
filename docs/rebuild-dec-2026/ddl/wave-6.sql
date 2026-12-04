-- docs/rebuild-dec-2026/ddl/wave-6.sql
--
-- Rebuild Wave 6 · Search pages and collections.
--
-- No schema change this wave: no new table, column, function or policy, and
-- nothing dropped or renamed. The list pages, the sitemap and the structured
-- data are code only.
--
-- One data fill, additive: published rows that have no area at all get one,
-- so the 8 new area pages list what is really there. Every value below is what
-- the nightly area pass (ingest/areasBackfill.ts) decides for that row, run as
-- a dry run against the live catalog on December 4, 2026:
--   source_venue    22  the row's source reads one venue's own calendar
--   venue_location  27  NEW in Wave 6: the venue the row resolves to (the same
--                       resolver the cards use) stands close to one area's
--                       centre, e.g. the Lobero is Downtown
--   seeded_venue    10  the hand-kept venue list names the place in the title
--   postcode         1  the address names Goleta
-- 33 of the 60 are placed by rules already live; the nightly pass would have
-- written them on its next run. Only empty columns are written ("where
-- neighborhood is null and nearby_zone is null"), so nothing set by hand or by
-- an earlier pass changes. 30 published rows stay without an area: most carry
-- the city-wide placeholder address "Santa Barbara, Santa Barbara, CA".
--
-- Applied by Claude through the Supabase tools (standing approval, Dec 3).

-- Downtown and State Street: 38 rows (seeded_venue, source_venue, venue_location)
--   [source_venue] USSB Holiday Play
--   [venue_location] Hilary Hahn - Santa Barbara
--   [seeded_venue] Food Distribution | Franklin Neighborhood Center
--   [venue_location] State Street Ballet - The Nutcracker
--   [source_venue] Live Music and Empanadas at Carr Winery
--   [venue_location] State Street Ballet - Santa Barbara
--   [venue_location] State Street Ballet - The Nutcracker
--   [seeded_venue] Volunteer Gardening | Alice Keck Park Memorial Garden
--   [venue_location] Demetri Martin
--   [venue_location] Chris Shiflett
--   [venue_location] Tina Schlieske
--   [source_venue] Christmas Eve Services
--   [seeded_venue] Volunteer Gardening | Alice Keck Park Memorial Garden
--   [source_venue] Earth Advocates Meeting
--   [venue_location] Jake Shimabukuro
--   [venue_location] Santa Barbara Festival Ballet - The Nutcracker
--   [venue_location] Santa Barbara Festival Ballet - The Nutcracker
--   [seeded_venue] Tea Dance | Carrillo Recreation Center
--   [seeded_venue] Chess Club | Louise Lowry Davis Center
--   [seeded_venue] Volunteer Gardening | Alice Keck Park Memorial Garden
--   [venue_location] State Street Ballet - The Nutcracker
--   [venue_location] Christmas Comedy Show
--   [venue_location] State Street Ballet - Santa Barbara
--   [seeded_venue] Volunteer Gardening | Alice Keck Park Memorial Garden
--   [source_venue] Homespun
--   [venue_location] The Milk Carton Kids
--   [venue_location] Helene Grimaud - Santa Barbara
--   [venue_location] Big Bad Voodoo Daddy
--   [source_venue] Solstice Walk
--   [venue_location] The Christmas Revels - Santa Barbara
--   [source_venue] Hanging of the Greens
--   [source_venue] Barrel Room Sessions - Mauve Pocket
--   [venue_location] Santa Barbara Symphony - Santa Barbara
--   [venue_location] An Irish Christmas - Santa Barbara
--   [source_venue] Do No Harm Band at Carr Winery
--   [seeded_venue] Comedy Night at Carrillo Recreation Center
--   [source_venue] Solstice Gathering
--   [seeded_venue] Food Distribution | Westside Neighborhood Center
update public.things set neighborhood = 'downtown', nearby_zone = 'downtown'
where neighborhood is null and nearby_zone is null and id in (
  '08a98727-561a-590b-85e5-3ce6f0306cd7',
  '16e86e19-b57a-5ccb-a477-953ff6718dde',
  '26d8611b-c62e-5902-94e6-62581f2266c4',
  '32620547-0e11-5c8f-ba83-cc6db46be406',
  '32819d18-39b8-5e8f-93e5-331071c2ad67',
  '3d8db526-7416-5484-9b62-58c0bec083d5',
  '42214ce2-da87-501a-b8e7-59e5b14ea7b9',
  '4ae4b9a8-9d8e-568c-8a73-ef49857a8ee7',
  '4cb416b4-03c8-586b-ae80-b8b3fc13b7d2',
  '4ceae316-c48e-538f-874a-e0036eb4b576',
  '54b9b1c3-6a35-510e-8660-4988a3abfaf7',
  '56e6ae7a-53bd-5aea-be55-893075978b71',
  '583b1422-26bb-598e-9d61-20ca7675ec1d',
  '5c1354cb-1145-5598-bdd4-21c39cf29a86',
  '6998eda2-2903-5bfc-9b68-d9a22e5aa66d',
  '6e2e5faf-bb6f-5d2d-8439-2fabe3f75c16',
  '7159ae16-0bad-5208-a276-d713648e22d3',
  '7877e01d-49d1-50b2-91e0-b39cc423485e',
  '7ed2d748-df98-5f92-bc53-3fe2b6db0281',
  '7ee31d39-b993-50ce-b8de-e77adaf69d83',
  '7fdf3430-3d20-50a4-b7ba-99b7d31778c1',
  '883e89d7-b99a-57df-b6ba-db5d4c1254fa',
  '90480f43-9acd-5d21-83d3-5b79a95d5582',
  'a5c92077-8ca1-5941-9587-92e2af1d7941',
  'a84d267b-2477-5a70-8677-afed1ecde99f',
  'a8659132-e8d2-55f1-a4da-1be09e61b43b',
  'badbaf59-7390-5c9c-bd89-95330c7ead83',
  'bfe80b5f-b10b-5270-9db4-0596c5e7eae9',
  'cb122e15-317e-5500-b49f-07deaa8c0f18',
  'd09da5ad-f442-5a42-a297-617921f4a54c',
  'd0e180b7-8650-56e1-b8f4-83eadef0d9f2',
  'd2293eb7-1900-59bb-ab9f-16e554881697',
  'e3a3ea06-9c52-5163-a6c0-b34ae54583b7',
  'e4a71d83-5f47-5175-935d-86bd0bb067eb',
  'e4f8daa5-c9c6-5ecf-b40f-c748e91bbedc',
  'eaa94250-7891-555d-a6ac-2002dc675a7f',
  'ee0301a8-b3c4-52fe-b618-e2f203c47e04',
  'fb12e88a-0c1a-5f4e-8a2b-96260765662a'
);

-- Goleta and Isla Vista: 14 rows (postcode, source_venue, venue_location)
--   [source_venue] Live Music w/ Solidarity
--   [source_venue] Live Music w/ Noise for Rent
--   [venue_location] Utah Valley Wolverines at UC Santa Barbara Gauchos Womens Basketball
--   [venue_location] California Baptist Lancers at UC Santa Barbara Gauchos Womens Basketba
--   [venue_location] Weber State Wildcats at UC Santa Barbara Gauchos Mens Basketball
--   [venue_location] UC Riverside Highlanders at UC Santa Barbara Gauchos Womens Basketball
--   [venue_location] Cal State Bakersfield Roadrunners at UC Santa Barbara Gauchos Womens B
--   [source_venue] Freefall, A Tom Petty Tribute
--   [postcode] Annual Old Town Goleta Holiday Parade
--   [venue_location] Cal Poly Mustangs at UC Santa Barbara Gauchos Mens Basketball
--   [source_venue] The Rachel Band
--   [source_venue] Josh Jenkins
--   [venue_location] Long Beach State at UC Santa Barbara Gauchos Mens Basketball
--   [venue_location] Cal State Fullerton Titans at UC Santa Barbara Gauchos Mens Basketball
update public.things set neighborhood = 'goleta', nearby_zone = 'goleta'
where neighborhood is null and nearby_zone is null and id in (
  '0d223c0f-5174-5b98-ab0d-572821e997b8',
  '1240d3ce-69e3-5c73-8f81-79a68c8e9ba5',
  '1e9ff683-beca-5def-bac2-0d5a416e05a5',
  '425cdcf2-abca-54d8-89db-bc80afdcb0ec',
  '5690ccde-23bd-58f4-ba6a-5102cc5572e7',
  '66a23897-21b4-5c1d-b82d-aca74fbfa930',
  '80179698-1c87-5d87-8af8-bde241d16839',
  '96189d41-2486-5e05-8abd-3de347db4b83',
  'ab2e86b2-0653-514d-87c1-e4462f815a88',
  'c299172d-8d35-5ae9-b9df-4976db18b043',
  'c3db1cd4-d932-5669-8954-1694d1021f65',
  'd3861c11-619c-5593-959e-847f835b1754',
  'f14a6ea4-ca9d-55cc-a471-1f7664770d7b',
  'f2c885c1-e80d-5cf6-b2ca-f4b555373c36'
);

-- Montecito, Summerland, and Carpinteria: 7 rows (source_venue)
--   [source_venue] Live Music: Matt Clark 2-5 pm / Food Truck: TBD!
--   [source_venue] Live Music: Teresa Russell, 6-9 pm / Food Truck: TBD!
--   [source_venue] Live Music: Do No Harm Band 6-9 pm / Food Truck: DisFruta
--   [source_venue] Live Music: The Hoodlum Friends , 6-9 pm
--   [source_venue] Holiday Sing-a-long, 5:00!
--   [source_venue] Live Music: Adam Giacopuzzi, 6-9 pm/ Food Truck: DisFruta
--   [source_venue] Mahjong! 6-8 pm!
-- Island Brewing is in Carpinteria: its seeded source now says so
-- (ingest/data/venues.json), so the card reads "Carpinteria", not "Montecito".
update public.things set neighborhood = 'carpinteria', nearby_zone = 'montecito'
where neighborhood is null and nearby_zone is null and id in (
  '51241d13-c8a0-58a6-811e-b79e4b15ad19',
  '66b06170-a7a5-5fe5-9f4d-e5e6b856dcc6',
  '6ed3dd0d-4a4d-5514-acd3-3c66dd87f547',
  '8265d76b-b3c9-5251-84ff-d5211c769243',
  '88b35535-3684-57f5-ac22-b0fd4475255b',
  'cb265243-0549-53e9-a7fe-a74d5c327ea3',
  'd5ec7690-f27a-54db-af90-8503f605ec95'
);

-- Waterfront and Harbor: 1 rows (seeded_venue)
--   [seeded_venue] Santa Barbara Arts & Crafts Show | Cabrillo Boulevard
update public.things set neighborhood = 'waterfront', nearby_zone = 'waterfront'
where neighborhood is null and nearby_zone is null and id in (
  '89630046-314d-55dc-b049-0d34b0170d53'
);
insert into public.audit_log (entity_type, entity_id, action, actor, payload)
values ('thing', null, 'backfill_areas', 'pipeline',
        '{"wave": 6, "written": 60, "by_area": {"Downtown and State Street": 38, "Goleta and Isla Vista": 14, "Montecito, Summerland, and Carpinteria": 7, "Waterfront and Harbor": 1}}'::jsonb);
