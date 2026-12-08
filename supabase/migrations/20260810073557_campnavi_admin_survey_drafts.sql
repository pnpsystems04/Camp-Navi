-- Historical migration marker recovered from the deployed migration ledger.
-- The current schema snapshot already contains the resulting survey access.
DO $$
BEGIN
  RAISE NOTICE 'campnavi_admin_survey_drafts is represented by the baseline snapshot';
END
$$;
