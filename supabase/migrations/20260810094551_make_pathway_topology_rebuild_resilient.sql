-- Historical migration marker recovered from the deployed migration ledger.
-- The current schema snapshot already contains the resilient topology trigger.
DO $$
BEGIN
  RAISE NOTICE 'make_pathway_topology_rebuild_resilient is represented by the baseline snapshot';
END
$$;
