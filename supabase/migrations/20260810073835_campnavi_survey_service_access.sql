-- Historical migration marker recovered from the deployed migration ledger.
-- The current schema snapshot already contains the resulting service grants.
DO $$
BEGIN
  RAISE NOTICE 'campnavi_survey_service_access is represented by the baseline snapshot';
END
$$;
