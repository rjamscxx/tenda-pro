import { db } from '@/lib/db'
import { dayCloses } from '@/lib/db/schema'
import { and, desc, eq, lt } from 'drizzle-orm'
import { isMissingTable } from '@/lib/queries/payments'

/**
 * Today's business date and its bounds, on the same Manila clock as the
 * Close Day screen and the Today ticker.
 */
export function manilaDayBounds(now = new Date()) {
  const today = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
  const start = new Date(`${today}T00:00:00+08:00`)
  const end = new Date(start.getTime() + 86_400_000)
  return { today, start, end, startIso: start.toISOString(), endIso: end.toISOString() }
}

export type DayCloseRow = typeof dayCloses.$inferSelect

/** Today's close (if counted) and the most recent earlier ones, or null if the table isn't there yet. */
export async function getDayCloses(venueId: string, today: string, recent = 14): Promise<{ todayClose: DayCloseRow | null; earlier: DayCloseRow[] } | null> {
  try {
    const [todayRows, earlier] = await Promise.all([
      db.select().from(dayCloses).where(and(eq(dayCloses.venueId, venueId), eq(dayCloses.businessDate, today))).limit(1),
      db.select().from(dayCloses)
        .where(and(eq(dayCloses.venueId, venueId), lt(dayCloses.businessDate, today)))
        .orderBy(desc(dayCloses.businessDate)).limit(recent),
    ])
    return { todayClose: todayRows[0] ?? null, earlier }
  } catch (e) {
    if (isMissingTable(e)) return null
    throw e
  }
}
