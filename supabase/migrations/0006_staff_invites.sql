-- Same table as supabase/migrations-manual/0014_staff_invites.sql, kept here so
-- drizzle's snapshot matches the schema. Written with IF NOT EXISTS (and the
-- foreign keys inline) so it is safe whether or not 0014 ran first.
CREATE TABLE IF NOT EXISTS "staff_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL REFERENCES "public"."accounts"("id") ON DELETE cascade,
	"email" text NOT NULL,
	"full_name" text,
	"invited_by" uuid REFERENCES "public"."users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_invites_account_idx" ON "staff_invites" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_invites_email_idx" ON "staff_invites" USING btree ("email");
