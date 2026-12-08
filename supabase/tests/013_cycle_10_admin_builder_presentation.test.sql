BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(5);

SELECT ok(public.is_valid_map_presentation_v1(
  '{"version":1,"public":{"style_token":"standard","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true},"layer_order":["buildings","pathways","facility_labels","entrances","gates"]}}'::JSONB
), 'an allowlisted complete layer order is valid');

SELECT is(public.is_valid_map_presentation_v1(
  '{"version":1,"public":{"style_token":"standard","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true},"layer_order":["buildings","pathways","buildings","entrances","gates"]}}'::JSONB
), false, 'duplicate public layers are rejected');

SELECT is(public.is_valid_map_presentation_v1(
  '{"version":1,"public":{"style_token":"standard","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true},"layer_order":["buildings","pathways","entrances","gates"]}}'::JSONB
), false, 'incomplete public layer orders are rejected');

SELECT is(public.is_valid_map_presentation_v1(
  '{"version":1,"public":{"style_token":"standard","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true},"layer_order":["buildings","pathways","facility_labels","entrances","custom"]}}'::JSONB
), false, 'unknown public layers are rejected');

INSERT INTO public.map_canvases (
  id, name, storage_path, original_filename, mime_type,
  south_west_lat, south_west_lng, north_east_lat, north_east_lng
) VALUES (
  'bbbbbbbb-0000-4000-8000-000000000013'::UUID,
  'Builder presentation fixture', 'test/builder-presentation.png', 'builder-presentation.png', 'image/png',
  14.59, 121.03, 14.62, 121.06
);

SELECT is(
  (SELECT presentation -> 'public' -> 'layer_order' FROM public.map_canvases
    WHERE id = 'bbbbbbbb-0000-4000-8000-000000000013'::UUID),
  '["pathways","buildings","facility_labels","entrances","gates"]'::JSONB,
  'new map drafts receive the safe default layer order'
);

SELECT * FROM finish();
ROLLBACK;
