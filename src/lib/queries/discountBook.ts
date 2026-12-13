import { db } from '@/lib/db'
import { saleAdjustments, saleReceipts, sales } from '@/lib/db/schema'
import { and, asc, eq, gte, inArray, lt } from 'drizzle-orm'
import { isMissingTable } from '@/lib/queries/payments'

/** One senior citizen or PWD sale, as a discount sales book lists it. */
export interface DiscountBookRow {
  saleId: string
  soldAt: Date
  receiptNo: number | null
  kind: 'senior' | 'pwd'
  holderName: string
  holderIdNumber: string
  qualified: number
  diners: number
  /** The bill before any discount. */
  gross: number
  vatExemptSales: number
  vatRemoved: number
  discount: number
  /** What the guest paid. */
  net: number
}

export interface DiscountBookTotals {
  count: number
  gross: number
  vatExemptSales: number
  vatRemoved: number
  discount: number
  net: number
}

const zero = (): DiscountBookTotals => ({ count: 0, gross: 0, vatExemptSales: 0, vatRemoved: 0, discount: 0, net: 0 })

export function bookTotals(rows: DiscountBookRow[]): { senior: DiscountBookTotals; pwd: DiscountBookTotals; all: DiscountBookTotals } {
  const out = { senior: zero(), pwd: zero(), all: zero() }
  for (const r of rows) {
    for (const t of [out[r.kind], out.all]) {
      t.count += 1
      t.gross += r.gross
      t.vatExemptSales += r.vatExemptSales
      t.vatRemoved += r.vatRemoved
      t.discount += r.discount
      t.net += r.net
    }
  }
  return out
}

/**
 * Every senior citizen and PWD sale between two instants, oldest first.
 * null until the database update for discounts (0017) has run.
 */
export async function getDiscountBook(venueId: string, start: Date, end: Date): Promise<DiscountBookRow[] | null> {
  let rows
  try {
    rows = await db.select({
      saleId: sales.id, soldAt: sales.soldAt, total: sales.total, isOnline: sales.isOnline, isPaid: sales.isPaid,
      kind: saleAdjustments.kind, subtotal: saleAdjustments.subtotal,
      vatRemoved: saleAdjustments.vatRemoved, statutoryDiscount: saleAdjustments.statutoryDiscount,
      vatExemptSales: saleAdjustments.vatExemptSales, qualified: saleAdjustments.qualified, diners: saleAdjustments.diners,
      holderName: saleAdjustments.holderName, holderIdNumber: saleAdjustments.holderIdNumber,
    }).from(saleAdjustments)
      .innerJoin(sales, eq(sales.id, saleAdjustments.saleId))
      .where(and(
        eq(saleAdjustments.venueId, venueId), eq(sales.venueId, venueId),
        inArray(saleAdjustments.kind, ['senior', 'pwd']),
        gte(sales.soldAt, start), lt(sales.soldAt, end),
      ))
      .orderBy(asc(sales.soldAt))
  } catch (e) {
    if (isMissingTable(e)) return null
    throw e
  }

  let numbers = new Map<string, number>()
  if (rows.length > 0) {
    try {
      const r = await db.select({ saleId: saleReceipts.saleId, number: saleReceipts.number }).from(saleReceipts)
        .where(and(eq(saleReceipts.venueId, venueId), inArray(saleReceipts.saleId, rows.map(x => x.saleId))))
      numbers = new Map(r.flatMap(x => x.saleId ? [[x.saleId, x.number] as [string, number]] : []))
    } catch (e) {
      if (!isMissingTable(e)) throw e
    }
  }

  return rows.map(r => ({
    saleId: r.saleId,
    soldAt: r.soldAt,
    receiptNo: numbers.get(r.saleId) ?? null,
    kind: r.kind as 'senior' | 'pwd',
    holderName: r.holderName ?? '',
    holderIdNumber: r.holderIdNumber ?? '',
    qualified: r.qualified,
    diners: r.diners,
    gross: r.subtotal,
    vatExemptSales: r.vatExemptSales,
    vatRemoved: r.vatRemoved,
    discount: r.statutoryDiscount,
    net: r.total,
  }))
}
