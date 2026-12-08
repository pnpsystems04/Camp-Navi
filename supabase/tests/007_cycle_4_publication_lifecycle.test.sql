BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(22);

TRUNCATE TABLE public.map_canvases RESTART IDENTITY CASCADE;

INSERT INTO auth.users (id)
VALUES ('00000000-0000-0000-0000-000000000042'::UUID)
ON CONFLICT (id) DO NOTHING;

CREATE TEMP TABLE cycle4_lifecycle_fixture (
  locations JSONB NOT NULL,
  pathways JSONB NOT NULL,
  buildings JSONB NOT NULL
) ON COMMIT DROP;

INSERT INTO cycle4_lifecycle_fixture (locations, pathways, buildings)
VALUES (
  '[
    {
      "type": "Feature",
      "id": "gate-2",
      "geometry": {"type": "Point", "coordinates": [121.031, 14.600]},
      "properties": {
        "name": "Gate 2",
        "code": "GATE_BONI_2",
        "location_type": "civilian_gate",
        "access_level": "civilian",
        "is_public": true,
        "is_approved_civilian_gate": true
      }
    },
    {
      "type": "Feature",
      "id": "public-entrance",
      "geometry": {"type": "Point", "coordinates": [121.049, 14.600]},
      "properties": {
        "name": "Public entrance",
        "code": "PUBLIC_ENTRANCE",
        "location_type": "facility_entrance",
        "access_level": "civilian",
        "is_public": true,
        "is_primary_entrance": true,
        "facility_building_code": "PUBLIC"
      }
    }
  ]'::JSONB,
  '[
    {
      "type": "Feature",
      "id": "gate-to-public",
      "geometry": {
        "type": "LineString",
        "coordinates": [[121.031, 14.600], [121.049, 14.600]]
      },
      "properties": {"name": "Civilian route"}
    }
  ]'::JSONB,
  '[
    {
      "type": "Feature",
      "id": "public-building",
      "geometry": {
        "type": "Polygon",
        "coordinates": [[
          [121.0485, 14.5995],
          [121.0495, 14.5995],
          [121.0495, 14.6005],
          [121.0485, 14.6005],
          [121.0485, 14.5995]
        ]]
      },
      "properties": {
        "name": "Public office",
        "code": "PUBLIC",
        "access_level": "civilian",
        "is_public": true
      }
    }
  ]'::JSONB
);

CREATE TEMP TABLE cycle4_lifecycle_state (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
) ON COMMIT DROP;

GRANT SELECT ON cycle4_lifecycle_fixture TO authenticated;
GRANT SELECT, INSERT, UPDATE ON cycle4_lifecycle_state TO authenticated;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000042","role":"authenticated","app_metadata":{"role":"admin"}}',
  true
);

INSERT INTO cycle4_lifecycle_state (key, value)
SELECT
  'draft-one',
  public.create_map_draft_v1(
    'Cycle 4 version one',
    'cycle-4/version-one.svg',
    'version-one.svg',
    'image/svg+xml',
    14.590,
    121.020,
    14.610,
    121.060,
    locations,
    pathways,
    '[]'::JSONB,
    buildings,
    NULL
  )
FROM cycle4_lifecycle_fixture;

SELECT ok(
  (SELECT (value ->> 'ok')::BOOLEAN FROM cycle4_lifecycle_state WHERE key = 'draft-one'),
  'a valid layout is saved as a draft'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM public.map_canvases
    WHERE id = (
      SELECT (value ->> 'canvas_id')::UUID
      FROM cycle4_lifecycle_state
      WHERE key = 'draft-one'
    )
      AND status = 'draft'
      AND NOT is_active
      AND published_at IS NULL
  ),
  'new drafts are inactive and unpublished'
);

SELECT is(
  jsonb_array_length(
    public.get_admin_map_layout_version_v1(
      (
        SELECT (value ->> 'canvas_id')::UUID
        FROM cycle4_lifecycle_state
        WHERE key = 'draft-one'
      )
    ) -> 'pathways'
  ),
  1,
  'the stored draft is available through the administrator preview DTO'
);

INSERT INTO cycle4_lifecycle_state (key, value)
SELECT
  'publish-one',
  public.publish_map_draft_v1((value ->> 'canvas_id')::UUID, true)
FROM cycle4_lifecycle_state
WHERE key = 'draft-one';

SELECT ok(
  (SELECT (value ->> 'ok')::BOOLEAN FROM cycle4_lifecycle_state WHERE key = 'publish-one'),
  'a valid draft publishes successfully'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM public.map_canvases
    WHERE id = (
      SELECT (value ->> 'canvas_id')::UUID
      FROM cycle4_lifecycle_state
      WHERE key = 'draft-one'
    )
      AND status = 'published'
      AND is_active
      AND published_at IS NOT NULL
      AND validation_report #>> '{valid}' = 'true'
  ),
  'publication persists validated published and active state'
);

SELECT is(
  (
    SELECT count(*)
    FROM public.map_publication_audit
    WHERE target_canvas_id = (
      SELECT (value ->> 'canvas_id')::UUID
      FROM cycle4_lifecycle_state
      WHERE key = 'draft-one'
    )
      AND action = 'publish'
      AND result = 'success'
      AND actor_id = '00000000-0000-0000-0000-000000000042'::UUID
  ),
  1::BIGINT,
  'publish audit records the administrator actor and result'
);

SELECT is(
  (
    SELECT count(*)
    FROM public.map_publication_audit
    WHERE target_canvas_id = (
      SELECT (value ->> 'canvas_id')::UUID
      FROM cycle4_lifecycle_state
      WHERE key = 'draft-one'
    )
      AND action = 'activate'
      AND result = 'success'
      AND actor_id = '00000000-0000-0000-0000-000000000042'::UUID
  ),
  1::BIGINT,
  'activation performed during publish has its own actor audit'
);

INSERT INTO cycle4_lifecycle_state (key, value)
SELECT
  'draft-two',
  public.create_map_draft_v1(
    'Cycle 4 version two',
    'cycle-4/version-two.svg',
    'version-two.svg',
    'image/svg+xml',
    14.590,
    121.020,
    14.610,
    121.060,
    fixture.locations,
    fixture.pathways,
    '[]'::JSONB,
    fixture.buildings,
    (state.value ->> 'canvas_id')::UUID
  )
FROM cycle4_lifecycle_fixture AS fixture
CROSS JOIN cycle4_lifecycle_state AS state
WHERE state.key = 'draft-one';

SELECT ok(
  EXISTS (
    SELECT 1
    FROM public.map_canvases
    WHERE id = (
      SELECT (value ->> 'canvas_id')::UUID
      FROM cycle4_lifecycle_state
      WHERE key = 'draft-two'
    )
      AND source_canvas_id = (
        SELECT (value ->> 'canvas_id')::UUID
        FROM cycle4_lifecycle_state
        WHERE key = 'draft-one'
      )
      AND status = 'draft'
  ),
  'the next draft records its source version without mutating it'
);

INSERT INTO cycle4_lifecycle_state (key, value)
SELECT
  'publish-two',
  public.publish_map_draft_v1((value ->> 'canvas_id')::UUID, true)
FROM cycle4_lifecycle_state
WHERE key = 'draft-two';

SELECT ok(
  (SELECT (value ->> 'ok')::BOOLEAN FROM cycle4_lifecycle_state WHERE key = 'publish-two'),
  'a second valid draft publishes successfully'
);

SELECT ok(
  (
    SELECT NOT first_canvas.is_active AND second_canvas.is_active
    FROM public.map_canvases AS first_canvas
    CROSS JOIN public.map_canvases AS second_canvas
    WHERE first_canvas.id = (
      SELECT (value ->> 'canvas_id')::UUID
      FROM cycle4_lifecycle_state
      WHERE key = 'draft-one'
    )
      AND second_canvas.id = (
        SELECT (value ->> 'canvas_id')::UUID
        FROM cycle4_lifecycle_state
        WHERE key = 'draft-two'
      )
  ),
  'activating version two deactivates version one'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM public.map_publication_audit
    WHERE action = 'activate'
      AND source_canvas_id = (
        SELECT (value ->> 'canvas_id')::UUID
        FROM cycle4_lifecycle_state
        WHERE key = 'draft-one'
      )
      AND target_canvas_id = (
        SELECT (value ->> 'canvas_id')::UUID
        FROM cycle4_lifecycle_state
        WHERE key = 'draft-two'
      )
      AND result = 'success'
  ),
  'activation audit records source and target versions'
);

INSERT INTO cycle4_lifecycle_state (key, value)
SELECT
  'rollback-one',
  public.rollback_map_canvas_v1((value ->> 'canvas_id')::UUID)
FROM cycle4_lifecycle_state
WHERE key = 'draft-one';

SELECT ok(
  (SELECT (value ->> 'ok')::BOOLEAN FROM cycle4_lifecycle_state WHERE key = 'rollback-one'),
  'an older valid published version can be rolled back'
);

SELECT is(
  (SELECT id FROM public.map_canvases WHERE is_active),
  (
    SELECT (value ->> 'canvas_id')::UUID
    FROM cycle4_lifecycle_state
    WHERE key = 'draft-one'
  ),
  'rollback makes the requested older version active'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM public.map_publication_audit
    WHERE action = 'rollback'
      AND source_canvas_id = (
        SELECT (value ->> 'canvas_id')::UUID
        FROM cycle4_lifecycle_state
        WHERE key = 'draft-two'
      )
      AND target_canvas_id = (
        SELECT (value ->> 'canvas_id')::UUID
        FROM cycle4_lifecycle_state
        WHERE key = 'draft-one'
      )
      AND result = 'success'
      AND actor_id = '00000000-0000-0000-0000-000000000042'::UUID
  ),
  'rollback audit records actor, source, target, and success'
);

SELECT ok(
  public.get_map_publication_history_v1(100) ->> 'kind' =
    'campnavi.map-publication-history'
    AND jsonb_array_length(
      public.get_map_publication_history_v1(100) -> 'versions'
    ) = 2,
  'history returns both immutable map versions'
);

SELECT is(
  jsonb_array_length(public.get_map_publication_history_v1(100) -> 'audit'),
  5,
  'history returns publish, activate, and rollback audit entries'
);

SELECT is(
  (
    SELECT count(*)
    FROM public.map_publication_audit
    WHERE actor_id = '00000000-0000-0000-0000-000000000042'::UUID
  ),
  5::BIGINT,
  'every lifecycle audit records the acting administrator'
);

SELECT throws_ok(
  format(
    'UPDATE public.map_canvases SET name = %L WHERE id = %L',
    'Mutated published name',
    (
      SELECT value ->> 'canvas_id'
      FROM cycle4_lifecycle_state
      WHERE key = 'draft-one'
    )
  ),
  '55000',
  'MAP_VERSION_IMMUTABLE',
  'published canvas metadata is immutable'
);

SELECT throws_ok(
  format(
    'UPDATE public.pathways SET name = %L WHERE canvas_id = %L',
    'Mutated published path',
    (
      SELECT value ->> 'canvas_id'
      FROM cycle4_lifecycle_state
      WHERE key = 'draft-one'
    )
  ),
  '55000',
  'MAP_VERSION_IMMUTABLE',
  'features belonging to published versions are immutable'
);

SELECT set_config('campnavi.audit_context', '', true);

SELECT throws_ok(
  format(
    'UPDATE public.map_canvases SET is_active = true WHERE id = %L',
    (
      SELECT value ->> 'canvas_id'
      FROM cycle4_lifecycle_state
      WHERE key = 'draft-two'
    )
  ),
  '55000',
  'MAP_ACTIVATION_RPC_REQUIRED',
  'direct table writes cannot bypass validated activation'
);

INSERT INTO cycle4_lifecycle_state (key, value)
SELECT
  'draft-three',
  public.create_map_draft_v1(
    'Cycle 4 version three',
    'cycle-4/version-three.svg',
    'version-three.svg',
    'image/svg+xml',
    14.590,
    121.020,
    14.610,
    121.060,
    fixture.locations,
    fixture.pathways,
    '[]'::JSONB,
    fixture.buildings,
    (state.value ->> 'canvas_id')::UUID
  )
FROM cycle4_lifecycle_fixture AS fixture
CROSS JOIN cycle4_lifecycle_state AS state
WHERE state.key = 'draft-one';

SELECT ok(
  (SELECT (value ->> 'ok')::BOOLEAN FROM cycle4_lifecycle_state WHERE key = 'draft-three'),
  'another valid snapshot can remain in draft status'
);

SELECT set_config('campnavi.audit_context', '', true);

SELECT throws_ok(
  format(
    'UPDATE public.map_canvases SET status = %L, published_at = now() WHERE id = %L',
    'published',
    (
      SELECT value ->> 'canvas_id'
      FROM cycle4_lifecycle_state
      WHERE key = 'draft-three'
    )
  ),
  '55000',
  'MAP_PUBLICATION_RPC_REQUIRED',
  'direct table writes cannot bypass validated publication'
);

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
