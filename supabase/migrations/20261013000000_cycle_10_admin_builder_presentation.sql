-- Phase 3: persist administrator-controlled public layer ordering while keeping
-- the presentation document allowlisted and backward compatible with Phase 2.

CREATE OR REPLACE FUNCTION public.is_valid_map_presentation_v1(p_presentation JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  public_settings JSONB;
  layers JSONB;
  layer_order JSONB;
BEGIN
  IF p_presentation IS NULL OR jsonb_typeof(p_presentation) <> 'object'
     OR p_presentation -> 'version' <> '1'::JSONB
     OR NOT (p_presentation ?& ARRAY['version', 'public'])
     OR p_presentation - 'version' - 'public' <> '{}'::JSONB THEN
    RETURN false;
  END IF;

  public_settings := p_presentation -> 'public';
  IF jsonb_typeof(public_settings) <> 'object'
     OR NOT (public_settings ?& ARRAY['style_token', 'layers'])
     OR public_settings - 'style_token' - 'layers' - 'layer_order' <> '{}'::JSONB
     OR jsonb_typeof(public_settings -> 'style_token') IS DISTINCT FROM 'string'
     OR public_settings ->> 'style_token' NOT IN ('standard', 'high-contrast') THEN
    RETURN false;
  END IF;

  layers := public_settings -> 'layers';
  IF jsonb_typeof(layers) <> 'object'
     OR NOT (layers ?& ARRAY['buildings', 'facility_labels', 'gates', 'entrances', 'pathways'])
     OR layers - 'buildings' - 'facility_labels' - 'gates' - 'entrances' - 'pathways' <> '{}'::JSONB
     OR jsonb_typeof(layers -> 'buildings') <> 'boolean'
     OR jsonb_typeof(layers -> 'facility_labels') <> 'boolean'
     OR layers -> 'gates' <> 'true'::JSONB
     OR layers -> 'entrances' <> 'true'::JSONB
     OR layers -> 'pathways' <> 'true'::JSONB THEN
    RETURN false;
  END IF;

  IF public_settings ? 'layer_order' THEN
    layer_order := public_settings -> 'layer_order';
    IF jsonb_typeof(layer_order) <> 'array' THEN
      RETURN false;
    END IF;
    IF jsonb_array_length(layer_order) <> 5 THEN
      RETURN false;
    END IF;
    IF EXISTS (
      SELECT 1
      FROM jsonb_array_elements_text(layer_order) AS item(value)
      WHERE item.value NOT IN ('pathways', 'buildings', 'facility_labels', 'entrances', 'gates')
    ) OR (
      SELECT count(DISTINCT item.value)
      FROM jsonb_array_elements_text(layer_order) AS item(value)
    ) <> 5 THEN
      RETURN false;
    END IF;
  END IF;

  RETURN true;
END;
$$;

ALTER TABLE public.map_canvases
  ALTER COLUMN presentation SET DEFAULT
  '{"version":1,"public":{"style_token":"standard","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true},"layer_order":["pathways","buildings","facility_labels","entrances","gates"]}}'::JSONB;

COMMENT ON COLUMN public.map_canvases.presentation IS
  'Immutable once published; versioned public-safe 2D style, visibility, and back-to-front layer order switched atomically with map geometry.';
