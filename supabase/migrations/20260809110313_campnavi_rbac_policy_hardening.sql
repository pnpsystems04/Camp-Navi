-- Historical migration marker recovered from the deployed migration ledger.
-- The current schema snapshot already contains the resulting policies and
-- grants, so this reconstruction intentionally performs no additional work.
DO $$
BEGIN
  RAISE NOTICE 'campnavi_rbac_policy_hardening is represented by the baseline snapshot';
END
$$;
