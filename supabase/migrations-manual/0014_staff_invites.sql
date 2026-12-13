-- Staff logins: an owner invites a teammate by email; when that person signs
-- up with the same (confirmed) email, onboarding lets them join the account as
-- staff. Idempotent.

CREATE TABLE IF NOT EXISTS "staff_invites" (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "account_id"  uuid NOT NULL REFERENCES "accounts"("id") ON DELETE CASCADE,
  "email"       text NOT NULL,
  "full_name"   text,
  "invited_by"  uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at"  timestamptz NOT NULL DEFAULT now(),
  "accepted_at" timestamptz,
  "revoked_at"  timestamptz
);

CREATE INDEX IF NOT EXISTS "staff_invites_account_idx" ON "staff_invites" ("account_id");
CREATE INDEX IF NOT EXISTS "staff_invites_email_idx" ON "staff_invites" ("email");

-- One open invite per email per account.
CREATE UNIQUE INDEX IF NOT EXISTS "staff_invites_open_unique"
  ON "staff_invites" ("account_id", "email")
  WHERE "accepted_at" IS NULL AND "revoked_at" IS NULL;

-- The app reads and writes this table only from the server (direct database
-- connection). Turn RLS on with no policies so the public API keys can't read
-- invite emails.
ALTER TABLE "staff_invites" ENABLE ROW LEVEL SECURITY;
