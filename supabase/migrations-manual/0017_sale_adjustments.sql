-- How each sale's total was reached: its discount (plain, senior citizen or
-- PWD) and service charge, with the senior or PWD holder's name and ID number
-- that the BIR asks the business to keep. Idempotent. Drizzle's
-- 0009_sale_adjustments creates the same table, so either can run first.

CREATE TABLE IF NOT EXISTS "sale_adjustments" (
  "sale_id"            uuid PRIMARY KEY REFERENCES "sales"("id") ON DELETE CASCADE,
  "venue_id"           uuid NOT NULL REFERENCES "venues"("id") ON DELETE CASCADE,
  "kind"               text NOT NULL,
  "subtotal"           integer NOT NULL,
  "regular_discount"   integer NOT NULL DEFAULT 0,
  "vat_removed"        integer NOT NULL DEFAULT 0,
  "statutory_discount" integer NOT NULL DEFAULT 0,
  "vat_exempt_sales"   integer NOT NULL DEFAULT 0,
  "service_charge"     integer NOT NULL DEFAULT 0,
  "qualified"          integer NOT NULL DEFAULT 0,
  "diners"             integer NOT NULL DEFAULT 0,
  "holder_name"        text,
  "holder_id_number"   text,
  "created_at"         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "sale_adjustments_kind_check" CHECK ("kind" in ('none', 'regular', 'senior', 'pwd'))
);
CREATE INDEX IF NOT EXISTS "sale_adjustments_venue_idx" ON "sale_adjustments" ("venue_id");

-- Sales made before this update have no row. Their receipts reprint with the
-- items and the total, and any difference shows as one adjustment line.

-- Same policy shape as every other venue table (see 0003).
ALTER TABLE "sale_adjustments" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sale_adjustments_venue" ON "sale_adjustments";
CREATE POLICY "sale_adjustments_venue" ON "sale_adjustments"
  FOR ALL USING (venue_id = ANY(auth_venue_ids()));
