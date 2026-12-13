import { db } from '@/lib/db'
import { saleAdjustments } from '@/lib/db/schema'
import { and, eq, inArray } from 'drizzle-orm'
import { isMissingTable } from '@/lib/queries/payments'
import type { Bill } from '@/lib/discounts'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export type SaleAdjustment = typeof saleAdjustments.$inferSelect

/** True once the sale_adjustments table exists (after db:apply-manual 0017). */
export async function adjustmentsReady(): Promise<boolean> {
  try {
    await db.select({ id: saleAdjustments.saleId }).from(saleAdjustments).limit(0)
    return true
  } catch (e) {
    if (isMissingTable(e)) return false
    throw e
  }
}

/**
 * Saves how a sale's total was reached, inside the sale's transaction.
 * Returns false if the table isn't there yet.
 */
export async function saveAdjustment(tx: Tx, p: {
  venueId: string; saleId: string; bill: Bill; holderName?: string | null; holderIdNumber?: string | null
}): Promise<boolean> {
  try {
    await tx.transaction(async sp => {
      await sp.insert(saleAdjustments).values({
        saleId: p.saleId, venueId: p.venueId, kind: p.bill.kind, subtotal: p.bill.subtotal,
        regularDiscount: p.bill.regularDiscount, vatRemoved: p.bill.vatRemoved,
        statutoryDiscount: p.bill.statutoryDiscount, vatExemptSales: p.bill.vatExemptSales,
        serviceCharge: p.bill.serviceCharge, qualified: p.bill.qualified, diners: p.bill.diners,
        holderName: p.holderName ?? null, holderIdNumber: p.holderIdNumber ?? null,
      })
    })
    return true
  } catch (e) {
    if (isMissingTable(e)) return false
    throw e
  }
}

/** A sale's adjustment row, or null if it has none or the table isn't there. */
export async function adjustmentOf(tx: Tx, saleId: string): Promise<SaleAdjustment | null> {
  try {
    return await tx.transaction(async sp => {
      const [r] = await sp.select().from(saleAdjustments).where(eq(saleAdjustments.saleId, saleId)).limit(1)
      return r ?? null
    })
  } catch (e) {
    if (isMissingTable(e)) return null
    throw e
  }
}

export async function dropAdjustment(tx: Tx, saleId: string): Promise<void> {
  try {
    await tx.transaction(async sp => { await sp.delete(saleAdjustments).where(eq(saleAdjustments.saleId, saleId)) })
  } catch (e) {
    if (!isMissingTable(e)) throw e
  }
}

/** Adjustment rows for a page of sales, keyed by sale id. */
export async function adjustmentsFor(venueId: string, saleIds: string[]): Promise<Map<string, SaleAdjustment>> {
  if (saleIds.length === 0) return new Map()
  try {
    const rows = await db.select().from(saleAdjustments)
      .where(and(eq(saleAdjustments.venueId, venueId), inArray(saleAdjustments.saleId, saleIds)))
    return new Map(rows.map(r => [r.saleId, r]))
  } catch (e) {
    if (isMissingTable(e)) return new Map()
    throw e
  }
}
