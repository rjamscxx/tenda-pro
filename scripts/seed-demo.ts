// Adds the sample business "Kusina ni Aling Nena (Sample)" as a separate
// venue under an existing Tenda Pro account, so the app can be tested with a
// month of realistic data without touching the account's real venue.
//
//   npm run db:seed-demo -- --email you@example.com
//   npm run db:seed-demo -- --email you@example.com --fresh   (rebuild it)
//   npm run db:seed-demo -- --email you@example.com --days 60
//
// Needs DATABASE_URL in .env.local. The account must already exist (sign up
// in the app first). --fresh only ever deletes the venue with the sample name.

import { db } from '@/lib/db'
import { users, venues } from '@/lib/db/schema'
import { and, eq, sql } from 'drizzle-orm'
import { purgeVenue } from '@/lib/venue-purge'
import { seedDemoBusiness } from '@/lib/demo/seed'
import { SAMPLE_VENUE_NAME } from '@/lib/demo/business'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const email = arg('email')?.trim().toLowerCase()
  const fresh = process.argv.includes('--fresh')
  const days = Number(arg('days') ?? 30)
  if (!email) throw new Error('Pass the owner email: --email you@example.com')
  if (!Number.isInteger(days) || days < 1 || days > 120) throw new Error('--days must be a whole number from 1 to 120')

  const [owner] = await db.select({ id: users.id, accountId: users.accountId, role: users.role })
    .from(users).where(sql`lower(${users.email}) = ${email}`).limit(1)
  if (!owner) throw new Error(`No Tenda Pro user with the email ${email}. Sign up in the app first.`)
  if (owner.role !== 'owner') throw new Error('That user is staff. Use the account owner\'s email.')

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: venues.id }).from(venues)
      .where(and(eq(venues.accountId, owner.accountId), eq(venues.name, SAMPLE_VENUE_NAME))).limit(1)
    if (existing && !fresh) {
      throw new Error(`"${SAMPLE_VENUE_NAME}" already exists on this account. Add --fresh to rebuild it.`)
    }
    if (existing) await purgeVenue(tx, existing.id)

    const [venue] = await tx.insert(venues).values({ accountId: owner.accountId, name: SAMPLE_VENUE_NAME })
      .returning({ id: venues.id })
    const counts = await seedDemoBusiness(tx, { venueId: venue.id, userId: owner.id, days, withVenueSettings: true })
    return { venueId: venue.id, replaced: !!existing, ...counts }
  })

  console.log(`${result.replaced ? 'Rebuilt' : 'Added'} "${SAMPLE_VENUE_NAME}" (${days} days):`)
  console.log(`  ${result.dishes} dishes, ${result.ingredients} ingredients, ${result.sales} sales, ${result.expenses} expenses, ${result.employees} staff, ${result.shifts} shifts`)
  console.log('Open Tenda Pro and pick the sample venue in the venue switcher at the top of the sidebar.')
}

main()
  .then(() => process.exit(0))
  .catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1) })
