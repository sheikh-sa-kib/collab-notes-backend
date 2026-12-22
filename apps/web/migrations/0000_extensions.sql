-- Up Migration
CREATE EXTENSION IF NOT EXISTS citext;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'uuidv7'
  ) THEN
    CREATE OR REPLACE FUNCTION uuidv7() RETURNS uuid AS $f$
    BEGIN
      RETURN gen_random_uuid();
    END;
    $f$ LANGUAGE plpgsql;
  END IF;
END;
$$;

--- Down Migration ---
DROP EXTENSION IF EXISTS citext CASCADE;
