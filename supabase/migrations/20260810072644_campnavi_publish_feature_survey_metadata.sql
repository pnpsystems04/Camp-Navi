-- Historical migration marker recovered from the deployed migration ledger.
-- The current schema snapshot already contains the resulting feature metadata.
DO $$
BEGIN
  RAISE NOTICE 'campnavi_publish_feature_survey_metadata is represented by the baseline snapshot';
END
$$;
