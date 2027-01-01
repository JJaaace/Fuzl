BEGIN;

CREATE TABLE fuzl.fuzl_account_preferences (
  "authSubject" uuid PRIMARY KEY,
  revision integer NOT NULL CHECK (revision > 0),
  paused boolean NOT NULL DEFAULT false,
  preferences jsonb CHECK (jsonb_typeof(preferences) = 'object'),
  "savedAt" timestamp(3),
  CHECK ((preferences IS NULL) = ("savedAt" IS NULL))
);

ALTER TABLE fuzl.fuzl_account_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fuzl.fuzl_account_preferences FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON fuzl.fuzl_account_preferences FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON fuzl.fuzl_account_preferences FROM authenticated;
  END IF;
END $$;

COMMIT;
