-- Cycle 5 compatibility: allow validation when safeupdate is enabled.
--
-- This version is ordered directly after Cycle 5 and before the still-pending
-- Cycle 6 migration. The deployment date can be later than the migration
-- version; dependency order is what the version preserves.
BEGIN;

DO $migration$
DECLARE
  validator REGPROCEDURE := pg_catalog.to_regprocedure(
    'private.validate_map_layout_cycle4(double precision,double precision,double precision,double precision,jsonb,jsonb,jsonb,jsonb,double precision,double precision)'
  );
  definition TEXT;
  unrestricted_zone_update TEXT := $fragment$
    UPDATE pg_temp.campnavi_validation_edges AS e
    SET intersects_restricted = EXISTS (
      SELECT 1
      FROM pg_temp.campnavi_validation_zones AS z
      WHERE extensions.ST_Intersects(e.geom, z.geom)
    );
$fragment$;
  safe_zone_update TEXT := $fragment$
    UPDATE pg_temp.campnavi_validation_edges AS e
    SET intersects_restricted = EXISTS (
      SELECT 1
      FROM pg_temp.campnavi_validation_zones AS z
      WHERE extensions.ST_Intersects(e.geom, z.geom)
    )
    WHERE true;
$fragment$;
  unrestricted_node_update TEXT := $fragment$
    UPDATE pg_temp.campnavi_validation_edges AS e
    SET
      source = (
        SELECT ep.node_id
        FROM pg_temp.campnavi_validation_endpoints AS ep
        WHERE ep.edge_id = e.id AND ep.endpoint_label = 'start'
      ),
      target = (
        SELECT ep.node_id
        FROM pg_temp.campnavi_validation_endpoints AS ep
        WHERE ep.edge_id = e.id AND ep.endpoint_label = 'end'
      );
$fragment$;
  safe_node_update TEXT := $fragment$
    UPDATE pg_temp.campnavi_validation_edges AS e
    SET
      source = (
        SELECT ep.node_id
        FROM pg_temp.campnavi_validation_endpoints AS ep
        WHERE ep.edge_id = e.id AND ep.endpoint_label = 'start'
      ),
      target = (
        SELECT ep.node_id
        FROM pg_temp.campnavi_validation_endpoints AS ep
        WHERE ep.edge_id = e.id AND ep.endpoint_label = 'end'
      )
    WHERE true;
$fragment$;
BEGIN
  IF validator IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '42883',
      MESSAGE = 'CYCLE5_VALIDATOR_REQUIRED',
      DETAIL = 'Apply Cycle 5 before the safeupdate compatibility migration.';
  END IF;

  definition := pg_catalog.pg_get_functiondef(validator);

  IF pg_catalog.strpos(definition, unrestricted_zone_update) = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'VALIDATOR_ZONE_UPDATE_NOT_FOUND',
      DETAIL = 'The Cycle 4 validator no longer matches the expected definition.';
  END IF;
  definition := pg_catalog.replace(
    definition,
    unrestricted_zone_update,
    safe_zone_update
  );

  IF pg_catalog.strpos(definition, unrestricted_node_update) = 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'VALIDATOR_NODE_UPDATE_NOT_FOUND',
      DETAIL = 'The Cycle 4 validator no longer matches the expected definition.';
  END IF;
  definition := pg_catalog.replace(
    definition,
    unrestricted_node_update,
    safe_node_update
  );

  EXECUTE definition;
END;
$migration$;

NOTIFY pgrst, 'reload schema';

COMMIT;
