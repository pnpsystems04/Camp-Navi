BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;
SELECT plan(12);

CREATE TEMP TABLE alignment_fixture AS SELECT
  '{"version":1,"canvasW":900,"canvasH":680,"georef":{"anchor":{"lat":14.61,"lng":121.05},"metersPerUnit":0.5,"bearingDeg":0}}'::JSONB AS alignment;
SELECT ok(public.is_valid_campus_alignment_v1(alignment), 'calibrated canvas metadata is valid') FROM alignment_fixture;
SELECT is(public.is_valid_campus_alignment_v1(NULL), false, 'explicit null metadata is invalid');
SELECT is(public.is_valid_campus_alignment_v1(jsonb_set(alignment, '{georef,metersPerUnit}', '0')), false,
  'zero scale is rejected') FROM alignment_fixture;
SELECT is(public.is_valid_campus_alignment_v1(jsonb_set(alignment, '{georef,anchor,lat}', '90')), false,
  'unusable polar anchor is rejected') FROM alignment_fixture;
SELECT is(public.is_valid_campus_alignment_v1(jsonb_set(alignment, '{georef,anchor,lat}', '85')), false,
  'the full canvas envelope must remain inside supported geographic limits') FROM alignment_fixture;
SELECT is(public.is_valid_campus_alignment_v1(alignment || '{"restricted_zones":[]}'), false,
  'private geometry cannot be embedded in public alignment') FROM alignment_fixture;
SELECT is(public.is_valid_campus_alignment_v1(jsonb_set(alignment, '{georef,bearingDeg}', '360')), false,
  'bearing must be normalized') FROM alignment_fixture;
SELECT ok(public.campus_alignment_matches_bounds_v1(alignment,
  14.61 - 170.0/111320, 121.05 - 225.0/(111320*cos(radians(14.61))),
  14.61 + 170.0/111320, 121.05 + 225.0/(111320*cos(radians(14.61)))),
  'georeference matches its projected envelope') FROM alignment_fixture;
SELECT is(public.campus_alignment_matches_bounds_v1(alignment,14.60,121.04,14.62,121.06), false,
  'mismatched geographic envelope is rejected') FROM alignment_fixture;

INSERT INTO public.map_canvases (id,name,storage_path,original_filename,mime_type,
  south_west_lat,south_west_lng,north_east_lat,north_east_lng,alignment)
SELECT 'bbbbbbbb-0000-4000-8000-000000000014'::UUID,'Aligned fixture','test/aligned.png','aligned.png','image/png',
  14.61 - 170.0/111320,121.05 - 225.0/(111320*cos(radians(14.61))),
  14.61 + 170.0/111320,121.05 + 225.0/(111320*cos(radians(14.61))),alignment FROM alignment_fixture;
INSERT INTO public.map_canvases (id,name,storage_path,original_filename,mime_type,
  south_west_lat,south_west_lng,north_east_lat,north_east_lng,source_canvas_id)
SELECT 'bbbbbbbb-0000-4000-8000-000000000015'::UUID,'Legacy clone','test/aligned.png','aligned.png','image/png',
  south_west_lat,south_west_lng,north_east_lat,north_east_lng,id
FROM public.map_canvases WHERE id='bbbbbbbb-0000-4000-8000-000000000014'::UUID;
SELECT is((SELECT alignment FROM public.map_canvases WHERE id='bbbbbbbb-0000-4000-8000-000000000015'::UUID),
  (SELECT alignment FROM alignment_fixture), 'legacy clone preserves source calibration');
SELECT throws_ok($$UPDATE public.map_canvases SET south_west_lat=14.60
  WHERE id='bbbbbbbb-0000-4000-8000-000000000015'::UUID$$, '23514', NULL,
  'changing envelope without calibration fails');
SELECT throws_ok($$UPDATE public.map_canvases SET alignment='{"version":1}'
  WHERE id='bbbbbbbb-0000-4000-8000-000000000015'::UUID$$, '23514', NULL,
  'table constraint prevents bypassing metadata validation');
SELECT * FROM finish();
ROLLBACK;
