-- Up Migration
-- Schema §3.9 and Rules.md Law 3: Awareness is ephemeral.
-- Cursors, selections, and typing indicators must NEVER be persisted in any table.
DO $$
DECLARE
  col RECORD;
BEGIN
  FOR col IN
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND column_name ~* '(cursor|awareness|selection|typing)'
  LOOP
    RAISE EXCEPTION 'CRITICAL INVARIANT VIOLATION: Forbidden awareness-shaped column "%" found in table "%". Awareness must never be persisted.',
      col.column_name, col.table_name;
  END LOOP;
END $$;

--- Down Migration ---
SELECT 1;
