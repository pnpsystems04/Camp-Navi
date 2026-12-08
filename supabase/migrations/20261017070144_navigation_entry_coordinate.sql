-- The supplied Gate 2 is about eight meters outside the approximate camp
-- quadrilateral. Allow its immediate entry point without shifting the gate
-- or loosening the rest of the authoring perimeter.
CREATE OR REPLACE FUNCTION camp_navigation.point(p JSONB) RETURNS extensions.geometry
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE geom extensions.geometry;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'array' OR jsonb_array_length(p) <> 2
    OR jsonb_typeof(p->0) IS DISTINCT FROM 'number' OR jsonb_typeof(p->1) IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'INVALID_COORDINATE';
  END IF;
  geom := extensions.ST_SetSRID(extensions.ST_MakePoint((p->>0)::DOUBLE PRECISION,(p->>1)::DOUBLE PRECISION),4326);
  IF NOT extensions.ST_Covers(extensions.ST_GeomFromText(
    'POLYGON((121.050085 14.609657,121.054872 14.610760,121.056697 14.606704,121.052081 14.604571,121.050085 14.609657))',4326),geom)
    AND extensions.ST_Distance(geom::extensions.geography,extensions.ST_SetSRID(extensions.ST_MakePoint(121.053093,14.610426),4326)::extensions.geography)>1 THEN
    RAISE EXCEPTION 'COORDINATE_OUTSIDE_CAMP';
  END IF;
  RETURN geom;
END $$;
