-- Historical migration marker recovered from the deployed migration ledger.
-- The current schema snapshot already contains the resulting columns.
DO $$
BEGIN
  RAISE NOTICE 'campnavi_survey_location_metadata is represented by the baseline snapshot';
END
$$;
