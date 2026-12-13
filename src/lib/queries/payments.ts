import { db } from '@/lib/db'
import { salePayments } from '@/lib/db/schema'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { sumByMethod, type PaymentMethod, type PaymentTotals } from '@/lib/payments'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Postgres "relation does not exist". The sale_payments and day_closes tables
 * come from a database update the owner runs; until then the app keeps
 * working and simply doesn't save payment methods.
 */
export function isMissingTable(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } }
  return err?.code === '42P01' || err?.cause?.code === '42P01'
}

/**
 * Records a payment inside the caller's transaction, in a savepoint so a
 * missing table can't undo the sale itself. Returns false if it wasn't saved.
 */
export async function recordPayment(tx: Tx, p: {
  venueId: string; saleId: string; method: PaymentMethod; amount: number; userId?: string | null; paidAt?: Date
}): Promise<boolean> {
  if (p.amount <= 0) return true
  try {
    await tx.transaction(async sp => {
      await sp.insert(salePayments).values({
        venueId: p.venueId, saleId: p.saleId, method: p.method, amount: p.amount,
        userId: p.userId ?? null, ...(p.paidAt ? { paidAt: p.paidAt } : {}),
      })
    })
    return true
  } catch (e) {
    if (isMissingTable(e)) return false
    throw e
  }
}

/** Removes a sale's payments (when it goes back to unpaid). */
export async function clearPayments(tx: Tx, saleId: string): Promise<void> {
  try {
    await tx.transaction(async sp => { await sp.delete(salePayments).where(eq(salePayments.saleId, saleId)) })
  } catch (e) {
    if (!isMissingTable(e)) throw e
  }
}

/**
 * Totals by method for payments taken between two instants, or null if the
 * payments table isn't there yet.
 */
export async function paymentTotals(venueId: string, fromIso: string, toIso: string): Promise<PaymentTotals | null> {
  try {
    const rows = await db.select({
      method: salePayments.method,
      amount: sql<string>`coalesce(sum(${salePayments.amount}::bigint), 0)`,
    })
      .from(salePayments)
      .where(and(
        eq(salePayments.venueId, venueId),
        sql`${salePayments.paidAt} >= ${fromIso}`,
        sql`${salePayments.paidAt} <  ${toIso}`,
      ))
      .groupBy(salePayments.method)
    return sumByMethod(rows.map(r => ({ method: r.method, amount: Number(r.amount) })))
  } catch (e) {
    if (isMissingTable(e)) return null
    throw e
  }
}

/** Methods used on each of these sales, in the order they were paid. */
export async function methodsForSales(venueId: string, saleIds: string[]): Promise<Map<string, PaymentMethod[]>> {
  const out = new Map<string, PaymentMethod[]>()
  if (saleIds.length === 0) return out
  try {
    const rows = await db.select({ saleId: salePayments.saleId, method: salePayments.method })
      .from(salePayments)
      .where(and(eq(salePayments.venueId, venueId), inArray(salePayments.saleId, saleIds)))
      .orderBy(salePayments.paidAt)
    for (const r of rows) {
      const list = out.get(r.saleId) ?? []
      if (!list.includes(r.method)) list.push(r.method)
      out.set(r.saleId, list)
    }
  } catch (e) {
    if (!isMissingTable(e)) throw e
  }
  return out
}
