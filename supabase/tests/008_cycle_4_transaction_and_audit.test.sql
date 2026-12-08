BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(15);

TRUNCATE TABLE public.map_canvases RESTART IDENTITY CASCADE;

INSERT INTO auth.users (id)
VALUES ('00000000-0000-0000-0000-000000000043'::UUID)
ON CONFLICT (id) DO NOTHING;

CREATE TEMP TABLE cycle4_transaction_fixture (
  locations JSONB NOT NULL,
  pathways JSONB NOT NULL,
  buildings JSONB NOT NULL
) ON COMMIT DROP;

INSERT INTO cycle4_transaction_fixture (locations, pathways, buildings)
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

CREATE TEMP TABLE cycle4_transaction_state (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
) ON COMMIT DROP;

GRANT SELECT ON cycle4_transaction_fixture TO authenticated;
GRANT SELECT, INSERT, UPDATE ON cycle4_transaction_state TO authenticated;

CREATE OR REPLACE FUNCTION public.cycle4_test_fail_topology()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.canvas_id::TEXT = current_setting('campnavi.test_fail_canvas', true) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'MAP_TOPOLOGY_FAILED';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER cycle4_test_fail_topology_trigger
BEFORE UPDATE OF geom ON public.pathways
FOR EACH ROW EXECUTE FUNCTION public.cycle4_test_fail_topology();

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000043","role":"authenticated","app_metadata":{"role":"admin"}}',
  true
);

INSERT INTO cycle4_transaction_state (key, value)
SELECT
  'active-draft',
  public.create_map_draft_v1(
    'Cycle 4 active baseline',
    'cycle-4/active.svg',
    'active.svg',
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
FROM cycle4_transaction_fixture;

INSERT INTO cycle4_transaction_state (key, value)
SELECT
  'active-publish',
  public.publish_map_draft_v1((value ->> 'canvas_id')::UUID, true)
FROM cycle4_transaction_state
WHERE key = 'active-draft';

SELECT ok(
  (SELECT (value ->> 'ok')::BOOLEAN FROM cycle4_transaction_state WHERE key = 'active-publish'),
  'test baseline publishes and becomes active'
);

INSERT INTO cycle4_transaction_state (key, value)
SELECT
  'failing-draft',
  public.create_map_draft_v1(
    'Cycle 4 failing topology',
    'cycle-4/failing.svg',
    'failing.svg',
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
FROM cycle4_transaction_fixture AS fixture
CROSS JOIN cycle4_transaction_state AS state
WHERE state.key = 'active-draft';

SELECT ok(
  (SELECT (value ->> 'ok')::BOOLEAN FROM cycle4_transaction_state WHERE key = 'failing-draft'),
  'the topology failure fixture is valid before publication'
);

SELECT set_config(
  'campnavi.test_fail_canvas',
  (
    SELECT value ->> 'canvas_id'
    FROM cycle4_transaction_state
    WHERE key = 'failing-draft'
  ),
  true
);

INSERT INTO cycle4_transaction_state (key, value)
SELECT
  'failed-publish',
  public.publish_map_draft_v1((value ->> 'canvas_id')::UUID, true)
FROM cycle4_transaction_state
WHERE key = 'failing-draft';

SELECT ok(
  NOT (
    SELECT (value ->> 'ok')::BOOLEAN
    FROM cycle4_transaction_state
    WHERE key = 'failed-publish'
  ),
  'a topology construction failure rejects publication'
);

SELECT is(
  (
    SELECT value #>> '{error,code}'
    FROM cycle4_transaction_state
    WHERE key = 'failed-publish'
  ),
  'MAP_TOPOLOGY_FAILED',
  'the failed operation returns the stable topology error'
);

SELECT is(
  (SELECT id FROM public.map_canvases WHERE is_active),
  (
    SELECT (value ->> 'canvas_id')::UUID
    FROM cycle4_transaction_state
    WHERE key = 'active-draft'
  ),
  'failed topology leaves the former active version untouched'
);

SELECT is(
  (
    SELECT status
    FROM public.map_canvases
    WHERE id = (
      SELECT (value ->> 'canvas_id')::UUID
      FROM cycle4_transaction_state
      WHERE key = 'failing-draft'
    )
  ),
  'draft',
  'the failed publication remains a draft'
);

SELECT is(
  (
    SELECT count(*)
    FROM public.map_publication_audit
    WHERE action = 'publish'
      AND target_canvas_id = (
        SELECT (value ->> 'canvas_id')::UUID
        FROM cycle4_transaction_state
        WHERE key = 'failing-draft'
      )
      AND source_canvas_id = (
        SELECT (value ->> 'canvas_id')::UUID
        FROM cycle4_transaction_state
        WHERE key = 'active-draft'
      )
      AND result = 'failure'
      AND error_code = 'MAP_TOPOLOGY_FAILED'
      AND actor_id = '00000000-0000-0000-0000-000000000043'::UUID
  ),
  1::BIGINT,
  'the failed publish records actor, source, target, result, and error'
);

SELECT is(
  (
    SELECT count(*)
    FROM public.map_publication_audit
    WHERE target_canvas_id = (
      SELECT (value ->> 'canvas_id')::UUID
      FROM cycle4_transaction_state
      WHERE key = 'failing-draft'
    )
      AND result = 'success'
  ),
  0::BIGINT,
  'a failed publish creates no false success audit'
);

INSERT INTO cycle4_transaction_state (key, value)
SELECT
  'invalid-draft',
  public.create_map_draft_v1(
    'Cycle 4 invalid layout',
    'cycle-4/invalid.svg',
    'invalid.svg',
    'image/svg+xml',
    14.590,
    121.020,
    14.610,
    121.060,
    '[]'::JSONB,
    '[]'::JSONB,
    '[]'::JSONB,
    '[]'::JSONB,
    NULL
  );

SELECT is(
  (
    SELECT value #>> '{error,code}'
    FROM cycle4_transaction_state
    WHERE key = 'invalid-draft'
  ),
  'MAP_LAYOUT_INVALID',
  'invalid layouts are rejected before a draft version is stored'
);

SELECT is(
  (SELECT count(*) FROM public.map_canvases),
  2::BIGINT,
  'invalid preflight creates no partial canvas or feature rows'
);

INSERT INTO cycle4_transaction_state (key, value)
SELECT
  'activate-draft',
  public.activate_map_canvas_v1((value ->> 'canvas_id')::UUID)
FROM cycle4_transaction_state
WHERE key = 'failing-draft';

SELECT is(
  (
    SELECT value #>> '{error,code}'
    FROM cycle4_transaction_state
    WHERE key = 'activate-draft'
  ),
  'MAP_VERSION_NOT_PUBLISHED',
  'draft versions cannot be activated'
);

SELECT is(
  (SELECT id FROM public.map_canvases WHERE is_active),
  (
    SELECT (value ->> 'canvas_id')::UUID
    FROM cycle4_transaction_state
    WHERE key = 'active-draft'
  ),
  'a rejected draft activation preserves the active version'
);

SELECT set_config('campnavi.audit_context', '', true);

SELECT throws_ok(
  $test$
    INSERT INTO public.map_publication_audit (
      action, result, error_code, error_message
    ) VALUES (
      'publish', 'failure', 'FORGED', 'Forged direct audit'
    )
  $test$,
  '42501',
  'new row violates row-level security policy for table "map_publication_audit"',
  'administrators cannot forge audit entries through direct table writes'
);

RESET ROLE;
SET LOCAL ROLE anon;

SELECT throws_ok(
  'SELECT count(*) FROM public.map_publication_audit',
  '42501',
  'permission denied for table map_publication_audit',
  'anonymous clients cannot read publication history directly'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","app_metadata":{"role":"civilian"}}',
  true
);

SELECT throws_ok(
  format(
    'SELECT public.publish_map_draft_v1(%L::UUID, true)',
    (
      SELECT value ->> 'canvas_id'
      FROM cycle4_transaction_state
      WHERE key = 'failing-draft'
    )
  ),
  '42501',
  'ADMIN_REQUIRED',
  'non-admin authenticated clients cannot publish drafts'
);

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
