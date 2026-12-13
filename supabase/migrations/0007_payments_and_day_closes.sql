-- Same tables as supabase/migrations-manual/0015_payments_and_day_closes.sql,
-- written with IF NOT EXISTS so either can run first.
CREATE TABLE IF NOT EXISTS "day_closes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL REFERENCES "public"."venues"("id") ON DELETE cascade,
	"business_date" date NOT NULL,
	"opening_float" integer DEFAULT 0 NOT NULL,
	"cash_out" integer DEFAULT 0 NOT NULL,
	"cash_sales" integer DEFAULT 0 NOT NULL,
	"expected_cash" integer DEFAULT 0 NOT NULL,
	"counted_cash" integer NOT NULL,
	"difference" integer NOT NULL,
	"payment_totals" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"note" text,
	"closed_by" uuid REFERENCES "public"."users"("id") ON DELETE set null,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "day_closes_venue_date_unique" UNIQUE("venue_id","business_date")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sale_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL REFERENCES "public"."venues"("id") ON DELETE cascade,
	"sale_id" uuid NOT NULL REFERENCES "public"."sales"("id") ON DELETE cascade,
	"method" text NOT NULL,
	"amount" integer NOT NULL,
	"paid_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid REFERENCES "public"."users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sale_payments_sale_idx" ON "sale_payments" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sale_payments_venue_paid_idx" ON "sale_payments" USING btree ("venue_id","paid_at");
