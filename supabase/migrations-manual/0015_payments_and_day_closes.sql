-- Payment methods per sale and the daily cash drawer close. Idempotent.
-- Drizzle's 0007_payments_and_day_closes creates the same tables with
-- IF NOT EXISTS, so either can run first.

CREATE TABLE IF NOT EXISTS "sale_payments" (
  "id"         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "venue_id"   uuid NOT NULL REFERENCES "venues"("id") ON DELETE CASCADE,
  "sale_id"    uuid NOT NULL REFERENCES "sales"("id") ON DELETE CASCADE,
  "method"     text NOT NULL,
  "amount"     integer NOT NULL,
  "paid_at"    timestamptz NOT NULL DEFAULT now(),
  "user_id"    uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "sale_payments_sale_idx" ON "sale_payments" ("sale_id");
CREATE INDEX IF NOT EXISTS "sale_payments_venue_paid_idx" ON "sale_payments" ("venue_id", "paid_at");

DO $$ BEGIN
  ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_method_check"
    CHECK ("method" IN ('cash', 'gcash', 'maya', 'card', 'other'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "day_closes" (
  "id"             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "venue_id"       uuid NOT NULL REFERENCES "venues"("id") ON DELETE CASCADE,
  "business_date"  date NOT NULL,
  "opening_float"  integer NOT NULL DEFAULT 0,
  "cash_out"       integer NOT NULL DEFAULT 0,
  "cash_sales"     integer NOT NULL DEFAULT 0,
  "expected_cash"  integer NOT NULL DEFAULT 0,
  "counted_cash"   integer NOT NULL,
  "difference"     integer NOT NULL,
  "payment_totals" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "note"           text,
  "closed_by"      uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "closed_at"      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "day_closes_venue_date_unique" UNIQUE ("venue_id", "business_date")
);

-- Sales already marked paid before this update have no payment rows; they
-- show as "Before payment tracking" in reports. Nothing is backfilled, so
-- no one's past totals are guessed.

-- Same policy shape as every other venue table (see 0003).
ALTER TABLE "sale_payments" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sale_payments_venue" ON "sale_payments";
CREATE POLICY "sale_payments_venue" ON "sale_payments"
  FOR ALL USING (venue_id = ANY(auth_venue_ids()));

ALTER TABLE "day_closes" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "day_closes_venue" ON "day_closes";
CREATE POLICY "day_closes_venue" ON "day_closes"
  FOR ALL USING (venue_id = ANY(auth_venue_ids()));
