-- Historical migration marker recovered from the deployed migration ledger.
-- The current schema snapshot already contains the resulting payload shape.
DO $$
BEGIN
  RAISE NOTICE 'campnavi_survey_layout_payloads is represented by the baseline snapshot';
END
$$;
