-- Reconstructed Cycle 0 baseline migration.
--
-- The deployed project's original migration bodies were not present in the
-- repository. The complete schema snapshot is therefore the authoritative
-- reconstruction source for the first deployed version. `\ir` is supported by
-- the Supabase CLI/psql migration runner and keeps this migration synchronized
-- with supabase/schema.sql until the history is fully normalized in a later
-- cycle.
\ir ../schema.sql
