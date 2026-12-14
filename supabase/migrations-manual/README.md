# Manual Supabase migrations

These SQL files hold schema changes that drizzle-kit cannot regenerate from
`src/lib/db/schema.ts`:

- **Row-Level Security policies** + the `auth_venue_ids()` helper function
- **Tables managed outside Drizzle** (e.g. `subscription_requests`, accessed via
  the raw `supabase.from(...)` client rather than via Drizzle)
- **Data backfills** (e.g. populating `users.email` from `auth.users` on the
  existing rows)

Drizzle's `db:migrate` does not touch these files. They are applied via
`npm run db:apply-manual`, which runs every `.sql` file in this folder in
lexicographic order.

## Apply order

Each file is **idempotent** (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`, etc.) so
re-running on a partially-set-up DB is safe.

1. `0003_perf_and_rls.sql` — extra perf indexes + RLS policies on every
   tenant-scoped table + the `auth_venue_ids()` SECURITY DEFINER helper.
2. `0011_subscription_requests.sql` — `subscription_requests` table for the
   manual GCash/bank-transfer upgrade flow.
3. `0012_add_email_to_users.sql` — adds `users.email` + backfills from
   `auth.users` for existing rows. The drizzle-generated `0004_quiet_human_robot`
   also adds the column (with `ADD COLUMN`, not `IF NOT EXISTS`); this file's
   `IF NOT EXISTS` makes it safe to apply in either order.
4. `0014_staff_invites.sql` — `staff_invites` table for staff logins (owner
   invites a teammate by email), with RLS on and no public policies. Drizzle's
   `0006_staff_invites` creates the same table with `IF NOT EXISTS`, so either
   can run first.
5. `0015_payments_and_day_closes.sql` — `sale_payments` (how each sale was
   paid) and `day_closes` (the daily cash drawer count), with RLS. Drizzle's
   `0007_payments_and_day_closes` creates the same tables with `IF NOT EXISTS`.
   The app keeps working before this runs; payment methods just aren't saved
   and Close Day asks for this update before it saves a count.
6. `0016_receipts_and_business_profile.sql` — `receipt_counters` and
   `sale_receipts` (receipt numbers in order with no gaps, and voids) and
   `business_profiles` (registered name, TIN, address, PTU number for
   receipts), with RLS. Drizzle's `0008_receipts_and_business_profile` creates
   the same tables with `IF NOT EXISTS`. Before this runs, sales save without
   a number and the Z-reading shows no receipt range.
7. `0017_sale_adjustments.sql` — `sale_adjustments` (each sale's discount,
   senior citizen or PWD discount with the holder's name and ID number, and
   service charge), with RLS. Drizzle's `0009_sale_adjustments` creates the
   same table with `IF NOT EXISTS`. Before this runs, sales still save with the
   right total, but the POS won't take a senior or PWD discount (it needs the
   ID number kept) and reprints show one adjustment line.
8. `0018_claude_connector.sql` — `mcp_oauth_clients`, `mcp_oauth_codes`,
   `mcp_tokens` and `mcp_tool_calls` for the Claude connector (MCP), with RLS
   on and no policies, since only the server reads them. Drizzle's
   `0010_claude_connector` creates the same tables with `IF NOT EXISTS`. Before
   this runs, the rest of the app works; Settings asks for this update and the
   connector answers "needs a database update".

## Fresh-install setup

```bash
npm run db:migrate         # drizzle: 0000 → 0004
npm run db:apply-manual    # RLS, subscription_requests, email backfill
```

## Adding a new manual migration

Use the next available number after the highest existing one in this folder.
Numbers here are independent of `supabase/migrations/` (drizzle-tracked).
Always write idempotent DDL.
