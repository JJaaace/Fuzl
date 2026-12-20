CREATE TABLE fuzl.fuzl_chat_plan_removals (
  id uuid PRIMARY KEY,
  "threadId" uuid NOT NULL REFERENCES fuzl.fuzl_chat_threads(id) ON DELETE CASCADE,
  "requestId" uuid NOT NULL,
  "sharedVersion" integer NOT NULL CHECK ("sharedVersion" >= 1),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "fuzl_chat_plan_removals_threadId_sharedVersion_idx" ON fuzl.fuzl_chat_plan_removals("threadId", "sharedVersion");
ALTER TABLE fuzl.fuzl_chat_plan_removals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE fuzl.fuzl_chat_plan_removals FROM PUBLIC, anon, authenticated;
