import { db } from '@/lib/db'
import { businessProfiles, receiptCounters, saleReceipts } from '@/lib/db/schema'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { isMissingTable } from '@/lib/queries/payments'
import type { BusinessProfile } from '@/lib/receipts'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Gives a sale the venue's next receipt number, inside the sale's own
 * transaction. The counter row stays locked until that transaction ends, so
 * two tills can't take the same number, and a sale that fails to save gives
 * its number back. Returns null if the receipts tables aren't there yet.
 */
export async function issueReceipt(tx: Tx, venueId: string, saleId: string): Promise<number | null> {
  try {
    return await tx.transaction(async sp => {
      const [c] = await sp.insert(receiptCounters)
        .values({ venueId, lastNumber: 1 })
        .onConflictDoUpdate({
          target: receiptCounters.venueId,
          set: { lastNumber: sql`${receiptCounters.lastNumber} + 1`, updatedAt: new Date() },
        })
        .returning({ n: receiptCounters.lastNumber })
      await sp.insert(saleReceipts).values({ venueId, saleId, number: c.n })
      return c.n
    })
  } catch (e) {
    if (isMissingTable(e)) return null
    throw e
  }
}

/**
 * Marks a sale's receipt void before the sale is deleted, keeping its number
 * and total so the day's Z-reading still accounts for it.
 */
export async function voidReceipt(tx: Tx, p: { venueId: string; saleId: string; total: number; userId: string }): Promise<void> {
  try {
    await tx.transaction(async sp => {
      await sp.update(saleReceipts)
        .set({ voidedAt: new Date(), voidedTotal: p.total, voidedBy: p.userId })
        .where(and(eq(saleReceipts.venueId, p.venueId), eq(saleReceipts.saleId, p.saleId), isNull(saleReceipts.voidedAt)))
    })
  } catch (e) {
    if (!isMissingTable(e)) throw e
  }
}

/** Receipt number of each of these sales that has one. */
export async function receiptNumbersFor(venueId: string, saleIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (saleIds.length === 0) return out
  try {
    const rows = await db.select({ saleId: saleReceipts.saleId, number: saleReceipts.number })
      .from(saleReceipts)
      .where(and(eq(saleReceipts.venueId, venueId), inArray(saleReceipts.saleId, saleIds)))
    for (const r of rows) if (r.saleId) out.set(r.saleId, r.number)
  } catch (e) {
    if (!isMissingTable(e)) throw e
  }
  return out
}

/** The owner's receipt details, null if none saved yet, or undefined if the table isn't there yet. */
export async function getBusinessProfile(venueId: string): Promise<BusinessProfile | null | undefined> {
  try {
    const [row] = await db.select({
      registeredName: businessProfiles.registeredName,
      tin:            businessProfiles.tin,
      address:        businessProfiles.address,
      ptuNumber:      businessProfiles.ptuNumber,
      receiptFooter:  businessProfiles.receiptFooter,
    }).from(businessProfiles).where(eq(businessProfiles.venueId, venueId)).limit(1)
    return row ?? null
  } catch (e) {
    if (isMissingTable(e)) return undefined
    throw e
  }
}
