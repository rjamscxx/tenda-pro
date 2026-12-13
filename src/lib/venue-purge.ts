import { db } from '@/lib/db'
import {
  venues, auditLogs, recipeItems, dishes, payrollItems, payrollRuns,
} from '@/lib/db/schema'
import { eq, inArray } from 'drizzle-orm'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Removes one venue and everything in it. Call inside a transaction.
 *
 * Most tables cascade from venues, but two links are ON DELETE RESTRICT
 * (recipe items → ingredients, payroll items → employees). Postgres can hit
 * those before the cascade clears them, so they go first. Audit logs only
 * lose their venue link on delete, so they are removed here as well.
 */
export async function purgeVenue(tx: Tx, venueId: string) {
  const runIds = (await tx.select({ id: payrollRuns.id }).from(payrollRuns)
    .where(eq(payrollRuns.venueId, venueId))).map(r => r.id)
  if (runIds.length > 0) {
    await tx.delete(payrollItems).where(inArray(payrollItems.payrollRunId, runIds))
  }

  const dishIds = (await tx.select({ id: dishes.id }).from(dishes)
    .where(eq(dishes.venueId, venueId))).map(d => d.id)
  if (dishIds.length > 0) {
    await tx.delete(recipeItems).where(inArray(recipeItems.dishId, dishIds))
  }

  await tx.delete(auditLogs).where(eq(auditLogs.venueId, venueId))
  await tx.delete(venues).where(eq(venues.id, venueId))
}
