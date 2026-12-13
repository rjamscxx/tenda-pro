-- Same table as supabase/migrations-manual/0017_sale_adjustments.sql,
-- written with IF NOT EXISTS so either can run first.
CREATE TABLE IF NOT EXISTS "sale_adjustments" (
	"sale_id" uuid PRIMARY KEY NOT NULL REFERENCES "public"."sales"("id") ON DELETE cascade,
	"venue_id" uuid NOT NULL REFERENCES "public"."venues"("id") ON DELETE cascade,
	"kind" text NOT NULL,
	"subtotal" integer NOT NULL,
	"regular_discount" integer DEFAULT 0 NOT NULL,
	"vat_removed" integer DEFAULT 0 NOT NULL,
	"statutory_discount" integer DEFAULT 0 NOT NULL,
	"vat_exempt_sales" integer DEFAULT 0 NOT NULL,
	"service_charge" integer DEFAULT 0 NOT NULL,
	"qualified" integer DEFAULT 0 NOT NULL,
	"diners" integer DEFAULT 0 NOT NULL,
	"holder_name" text,
	"holder_id_number" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_adjustments_kind_check" CHECK ("sale_adjustments"."kind" in ('none', 'regular', 'senior', 'pwd'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sale_adjustments_venue_idx" ON "sale_adjustments" USING btree ("venue_id");
