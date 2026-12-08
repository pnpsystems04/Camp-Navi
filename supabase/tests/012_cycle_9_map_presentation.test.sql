BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(9);

SELECT ok(public.is_valid_map_presentation_v1(
  '{"version":1,"public":{"style_token":"standard","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true}}}'::JSONB
), 'default public presentation is valid');

SELECT ok(public.is_valid_map_presentation_v1(
  '{"version":1,"public":{"style_token":"high-contrast","layers":{"buildings":false,"facility_labels":false,"gates":true,"entrances":true,"pathways":true}}}'::JSONB
), 'approved contrast and optional hidden layers are valid');

SELECT is(public.is_valid_map_presentation_v1(
  '{"version":1,"public":{"style_token":"custom-css","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true}}}'::JSONB
), false, 'arbitrary style tokens are rejected');

SELECT is(public.is_valid_map_presentation_v1(
  '{"version":1,"public":{"style_token":null,"layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true}}}'::JSONB
), false, 'null style tokens are rejected');

SELECT is(public.is_valid_map_presentation_v1(
  '{"version":1,"public":{"style_token":"standard","layers":{"buildings":true,"facility_labels":true,"gates":false,"entrances":true,"pathways":true}}}'::JSONB
), false, 'navigation anchors cannot be hidden');

SELECT is(public.is_valid_map_presentation_v1(
  '{"version":1,"public":{"style_token":"standard","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true}},"admin":{"secret":"x"}}'::JSONB
), false, 'unknown and admin-only fields are rejected');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_catalog.pg_constraint
  WHERE conrelid = 'public.map_canvases'::regclass
    AND conname = 'map_canvases_presentation_valid'
), 'database enforces the presentation allowlist');

INSERT INTO public.map_canvases (
  id, name, storage_path, original_filename, mime_type,
  south_west_lat, south_west_lng, north_east_lat, north_east_lng
) VALUES (
  'bbbbbbbb-0000-4000-8000-000000000012'::UUID,
  'Presentation regression fixture', 'test/presentation.png', 'presentation.png', 'image/png',
  14.59, 121.03, 14.62, 121.06
);

SELECT is(
  (SELECT presentation -> 'public' ->> 'style_token' FROM public.map_canvases
    WHERE id = 'bbbbbbbb-0000-4000-8000-000000000012'::UUID),
  'standard', 'legacy draft creation receives the default presentation'
);

SELECT set_config('campnavi.audit_context', 'publication_rpc', true);
UPDATE public.map_canvases
SET status = 'published', published_at = now()
WHERE id = 'bbbbbbbb-0000-4000-8000-000000000012'::UUID;

SELECT throws_ok($test$
  UPDATE public.map_canvases
  SET presentation = '{"version":1,"public":{"style_token":"high-contrast","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true}}}'::JSONB
  WHERE id = 'bbbbbbbb-0000-4000-8000-000000000012'::UUID
$test$, '55000', 'MAP_VERSION_IMMUTABLE',
  'published presentation is immutable with its geometry');

SELECT * FROM finish();
ROLLBACK;
