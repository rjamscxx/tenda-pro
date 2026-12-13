-- Numbered receipts, voids and the business details printed on receipts and
-- the Z-reading. Idempotent. Drizzle's 0008_receipts_and_business_profile
-- creates the same tables with IF NOT EXISTS, so either can run first.

CREATE TABLE IF NOT EXISTS "business_profiles" (
  "venue_id"        uuid PRIMARY KEY REFERENCES "venues"("id") ON DELETE CASCADE,
  "registered_name" text,
  "tin"             text,
  "address"         text,
  "ptu_number"      text,
  "receipt_footer"  text,
  "updated_at"      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "receipt_counters" (
  "venue_id"    uuid PRIMARY KEY REFERENCES "venues"("id") ON DELETE CASCADE,
  "last_number" integer NOT NULL DEFAULT 0,
  "updated_at"  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "sale_receipts" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "venue_id"     uuid NOT NULL REFERENCES "venues"("id") ON DELETE CASCADE,
  "sale_id"      uuid REFERENCES "sales"("id") ON DELETE SET NULL,
  "number"       integer NOT NULL,
  "issued_at"    timestamptz NOT NULL DEFAULT now(),
  "voided_at"    timestamptz,
  "voided_total" integer,
  "voided_by"    uuid REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "sale_receipts_venue_number_unique" UNIQUE ("venue_id", "number"),
  CONSTRAINT "sale_receipts_sale_unique" UNIQUE ("sale_id")
);
CREATE INDEX IF NOT EXISTS "sale_receipts_venue_issued_idx" ON "sale_receipts" ("venue_id", "issued_at");

-- Sales made before this update keep no number; numbering starts at 1 with
-- the first sale after it. Nothing is backfilled, so no past receipt is
-- given a number it never had.

-- Same policy shape as every other venue table (see 0003).
ALTER TABLE "business_profiles" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "business_profiles_venue" ON "business_profiles";
CREATE POLICY "business_profiles_venue" ON "business_profiles"
  FOR ALL USING (venue_id = ANY(auth_venue_ids()));

ALTER TABLE "receipt_counters" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "receipt_counters_venue" ON "receipt_counters";
CREATE POLICY "receipt_counters_venue" ON "receipt_counters"
  FOR ALL USING (venue_id = ANY(auth_venue_ids()));

ALTER TABLE "sale_receipts" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sale_receipts_venue" ON "sale_receipts";
CREATE POLICY "sale_receipts_venue" ON "sale_receipts"
  FOR ALL USING (venue_id = ANY(auth_venue_ids()));
