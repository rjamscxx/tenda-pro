-- Same tables as supabase/migrations-manual/0016_receipts_and_business_profile.sql,
-- written with IF NOT EXISTS so either can run first.
CREATE TABLE IF NOT EXISTS "business_profiles" (
	"venue_id" uuid PRIMARY KEY NOT NULL REFERENCES "public"."venues"("id") ON DELETE cascade,
	"registered_name" text,
	"tin" text,
	"address" text,
	"ptu_number" text,
	"receipt_footer" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "receipt_counters" (
	"venue_id" uuid PRIMARY KEY NOT NULL REFERENCES "public"."venues"("id") ON DELETE cascade,
	"last_number" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sale_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL REFERENCES "public"."venues"("id") ON DELETE cascade,
	"sale_id" uuid REFERENCES "public"."sales"("id") ON DELETE set null,
	"number" integer NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_total" integer,
	"voided_by" uuid REFERENCES "public"."users"("id") ON DELETE set null,
	CONSTRAINT "sale_receipts_venue_number_unique" UNIQUE("venue_id","number"),
	CONSTRAINT "sale_receipts_sale_unique" UNIQUE("sale_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sale_receipts_venue_issued_idx" ON "sale_receipts" USING btree ("venue_id","issued_at");
