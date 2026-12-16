ALTER TABLE fuzl.fuzl_chat_messages ADD COLUMN mentions jsonb;
CREATE TABLE fuzl.fuzl_chat_attachments (
  id uuid PRIMARY KEY,
  "messageId" uuid NOT NULL REFERENCES fuzl.fuzl_chat_messages(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0 AND position < 2),
  width integer NOT NULL CHECK (width BETWEEN 1 AND 2048),
  height integer NOT NULL CHECK (height BETWEEN 1 AND 2048),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 1048576),
  UNIQUE ("messageId", position)
);
CREATE TABLE fuzl.fuzl_chat_profiles (
  "authSubject" uuid PRIMARY KEY,
  "displayName" varchar(60) NOT NULL,
  "avatarId" uuid,
  picture bytea CHECK (picture IS NULL OR octet_length(picture) BETWEEN 1 AND 524288),
  CHECK (("avatarId" IS NULL) = (picture IS NULL))
);
ALTER TABLE fuzl.fuzl_chat_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE fuzl.fuzl_chat_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fuzl.fuzl_chat_attachments, fuzl.fuzl_chat_profiles FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON fuzl.fuzl_chat_attachments, fuzl.fuzl_chat_profiles FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON fuzl.fuzl_chat_attachments, fuzl.fuzl_chat_profiles FROM authenticated;
  END IF;
END $$;
