-- Historical migration marker recovered from the deployed migration ledger.
-- The current schema snapshot already contains the resulting publish behavior.
DO $$
BEGIN
  RAISE NOTICE 'campnavi_publish_survey_metadata is represented by the baseline snapshot';
END
$$;
