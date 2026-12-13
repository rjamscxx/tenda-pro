import { db } from '@/lib/db'
import { dayCloses, sales, saleReceipts } from '@/lib/db/schema'
import { and, eq, gte, lt, not, sql } from 'drizzle-orm'
import { isMissingTable, paymentTotals } from '@/lib/queries/payments'
import { vatBreakdown } from '@/lib/receipts'
import type { PaymentTotals } from '@/lib/payments'

/** A sale counts once it's real: every counter sale, and online orders once confirmed. */
const counted = sql`not (${sales.isOnline} and not ${sales.isPaid})`

export interface ZReading {
  date: string
  receipts: { first: number | null; last: number | null; count: number } | null
  voids: { count: number; total: number } | null
  sales: { count: number; net: number; gross: number }
  byChannel: { channel: string; count: number; total: number }[]
  vat: { vatable: number; vat: number; nonVat: number }
  payments: PaymentTotals | null
  unpaid: { count: number; total: number }
  grandTotal: { beginning: number; ending: number }
  close: typeof dayCloses.$inferSelect | null
}

/** Today's date on the Manila clock, and whether a YYYY-MM-DD is a real, not-future day. */
export function isZDate(d: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const t = new Date(`${d}T00:00:00Z`)
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d && d <= today
}

/**
 * The end-of-day Z-reading for one business day (Manila time): receipt range,
 * sales, voids, VAT, payments by method, unpaid tabs, the running grand total
 * and the drawer count if one was saved.
 */
export async function getZReading(venueId: string, date: string, vatRegistered: boolean): Promise<ZReading> {
  const start = new Date(`${date}T00:00:00+08:00`)
  const end = new Date(start.getTime() + 86_400_000)
  const inDay = and(eq(sales.venueId, venueId), gte(sales.soldAt, start), lt(sales.soldAt, end), counted)

  const [channels, [unpaid], [before], payments, receipts, voids, close] = await Promise.all([
    db.select({
      channel: sales.channel,
      count:   sql<string>`count(*)`,
      total:   sql<string>`coalesce(sum(${sales.total}::bigint), 0)`,
    }).from(sales).where(inDay).groupBy(sales.channel),
    db.select({ count: sql<string>`count(*)`, total: sql<string>`coalesce(sum(${sales.total}::bigint), 0)` })
      .from(sales).where(and(inDay, not(sales.isPaid))),
    db.select({ total: sql<string>`coalesce(sum(${sales.total}::bigint), 0)` })
      .from(sales).where(and(eq(sales.venueId, venueId), lt(sales.soldAt, start), counted)),
    paymentTotals(venueId, start.toISOString(), end.toISOString()),
    (async () => {
      try {
        const [r] = await db.select({
          first: sql<number | null>`min(${saleReceipts.number})`,
          last:  sql<number | null>`max(${saleReceipts.number})`,
          count: sql<string>`count(*)`,
        }).from(saleReceipts)
          .where(and(eq(saleReceipts.venueId, venueId), gte(saleReceipts.issuedAt, start), lt(saleReceipts.issuedAt, end)))
        return { first: r.first, last: r.last, count: Number(r.count) }
      } catch (e) {
        if (isMissingTable(e)) return null
        throw e
      }
    })(),
    (async () => {
      try {
        const [r] = await db.select({
          count: sql<string>`count(*)`,
          total: sql<string>`coalesce(sum(${saleReceipts.voidedTotal}::bigint), 0)`,
        }).from(saleReceipts)
          .where(and(eq(saleReceipts.venueId, venueId), gte(saleReceipts.voidedAt, start), lt(saleReceipts.voidedAt, end)))
        return { count: Number(r.count), total: Number(r.total) }
      } catch (e) {
        if (isMissingTable(e)) return null
        throw e
      }
    })(),
    (async () => {
      try {
        const [r] = await db.select().from(dayCloses)
          .where(and(eq(dayCloses.venueId, venueId), eq(dayCloses.businessDate, date))).limit(1)
        return r ?? null
      } catch (e) {
        if (isMissingTable(e)) return null
        throw e
      }
    })(),
  ])

  const byChannel = channels
    .map(c => ({ channel: c.channel, count: Number(c.count), total: Number(c.total) }))
    .sort((a, b) => b.total - a.total)
  const net = byChannel.reduce((t, c) => t + c.total, 0)
  const count = byChannel.reduce((t, c) => t + c.count, 0)
  const beginning = Number(before.total)

  return {
    date,
    receipts: receipts && receipts.count > 0 ? receipts : receipts ? { first: null, last: null, count: 0 } : null,
    voids,
    sales: { count, net, gross: net + (voids?.total ?? 0) },
    byChannel,
    vat: vatBreakdown(net, vatRegistered),
    payments,
    unpaid: { count: Number(unpaid.count), total: Number(unpaid.total) },
    grandTotal: { beginning, ending: beginning + net },
    close,
  }
}
