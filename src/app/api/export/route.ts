import { NextRequest, NextResponse } from 'next/server'
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { sales, saleItems, dishes, expenses, salePayments, dayCloses, users, saleReceipts, saleAdjustments } from '@/lib/db/schema'
import { formatReceiptNo } from '@/lib/receipts'
import { DISCOUNT_LABEL, type DiscountKind } from '@/lib/discounts'
import { bookTotals, getDiscountBook } from '@/lib/queries/discountBook'
import { requireVenue } from '@/lib/queries/auth'
import { canSeeFinancials } from '@/lib/permissions'
import { isMissingTable } from '@/lib/queries/payments'
import { PAYMENT_LABEL, PAYMENT_METHODS, type PaymentMethod } from '@/lib/payments'
import { firstName } from '@/lib/people'
import { toCsv, pesos, type CsvCell } from '@/lib/csv'
import { EXPORT_KINDS, parseExportRange, localDay, daysBetween, type ExportKind, type ExportRange } from '@/lib/exportRange'

// Sales, expenses and daily totals as spreadsheets for BIR records or an
// accountant. Owner only: these carry the whole business's money.

export const dynamic = 'force-dynamic'

const CHANNEL: Record<string, string> = { dine_in: 'Dine-in', takeout: 'Takeout', delivery: 'Delivery', other: 'Other' }
const CATEGORY: Record<string, string> = {
  ingredients: 'Ingredients', labor: 'Labor', rent: 'Rent',
  utilities: 'Utilities', marketing: 'Marketing', other: 'Other',
}
// Enough for a busy year; a bigger pull should be split by month.
const MAX_ROWS = 50_000

type Venue = { id: string; name: string; timezone: string }

/** Payments in range, or null before the database update that adds them. */
async function paymentsBetween(venueId: string, r: ExportRange) {
  try {
    return await db.select({
      saleId: salePayments.saleId, method: salePayments.method,
      amount: salePayments.amount, paidAt: salePayments.paidAt,
    }).from(salePayments)
      .where(and(eq(salePayments.venueId, venueId), gte(salePayments.paidAt, r.start), lt(salePayments.paidAt, r.end)))
  } catch (e) {
    if (isMissingTable(e)) return null
    throw e
  }
}

async function salesCsv(venue: Venue, accountId: string, r: ExportRange): Promise<string> {
  const tz = venue.timezone
  const rows = await db.select({
    id: sales.id, soldAt: sales.soldAt, channel: sales.channel, total: sales.total,
    isPaid: sales.isPaid, isOnline: sales.isOnline, customerName: sales.customerName,
    paymentRef: sales.paymentRef, note: sales.note, userId: sales.userId,
  }).from(sales)
    .where(and(eq(sales.venueId, venue.id), gte(sales.soldAt, r.start), lt(sales.soldAt, r.end)))
    .orderBy(asc(sales.soldAt))
    .limit(MAX_ROWS)

  // Items and payment methods are read by the same date range with a join,
  // not by a long list of ids.
  const [items, methods, people, receipts, adjustments] = await Promise.all([
    db.select({ saleId: saleItems.saleId, qty: saleItems.qty, name: dishes.name })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .leftJoin(dishes, eq(dishes.id, saleItems.dishId))
      .where(and(eq(sales.venueId, venue.id), gte(sales.soldAt, r.start), lt(sales.soldAt, r.end))),
    (async () => {
      try {
        return await db.select({ saleId: salePayments.saleId, method: salePayments.method, amount: salePayments.amount })
          .from(salePayments)
          .innerJoin(sales, eq(sales.id, salePayments.saleId))
          .where(and(eq(sales.venueId, venue.id), gte(sales.soldAt, r.start), lt(sales.soldAt, r.end)))
          .orderBy(asc(salePayments.paidAt))
      } catch (e) {
        if (isMissingTable(e)) return []
        throw e
      }
    })(),
    db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users).where(eq(users.accountId, accountId)),
    (async () => {
      try {
        return await db.select({ saleId: saleReceipts.saleId, number: saleReceipts.number })
          .from(saleReceipts)
          .innerJoin(sales, eq(sales.id, saleReceipts.saleId))
          .where(and(eq(sales.venueId, venue.id), gte(sales.soldAt, r.start), lt(sales.soldAt, r.end)))
      } catch (e) {
        if (isMissingTable(e)) return []
        throw e
      }
    })(),
    (async () => {
      try {
        return await db.select({
          saleId: saleAdjustments.saleId, kind: saleAdjustments.kind,
          regularDiscount: saleAdjustments.regularDiscount, statutoryDiscount: saleAdjustments.statutoryDiscount,
          vatRemoved: saleAdjustments.vatRemoved, vatExemptSales: saleAdjustments.vatExemptSales,
          serviceCharge: saleAdjustments.serviceCharge,
          holderName: saleAdjustments.holderName, holderIdNumber: saleAdjustments.holderIdNumber,
        }).from(saleAdjustments)
          .innerJoin(sales, eq(sales.id, saleAdjustments.saleId))
          .where(and(eq(sales.venueId, venue.id), gte(sales.soldAt, r.start), lt(sales.soldAt, r.end)))
      } catch (e) {
        if (isMissingTable(e)) return []
        throw e
      }
    })(),
  ])
  const receiptBy = new Map(receipts.map(x => [x.saleId, x.number]))
  const adjBy = new Map(adjustments.map(a => [a.saleId, a]))

  const itemsBy = new Map<string, string[]>()
  for (const i of items) {
    const list = itemsBy.get(i.saleId) ?? []
    list.push(`${i.qty}× ${i.name ?? 'Deleted item'}`)
    itemsBy.set(i.saleId, list)
  }
  // One method prints as its name; a split bill prints each part with its amount.
  const partsBy = new Map<string, { label: string; amount: number }[]>()
  for (const m of methods) {
    const list = partsBy.get(m.saleId) ?? []
    list.push({ label: PAYMENT_LABEL[m.method as PaymentMethod] ?? 'Other', amount: m.amount })
    partsBy.set(m.saleId, list)
  }
  const paidBy = (saleId: string) => {
    const parts = partsBy.get(saleId) ?? []
    return parts.length > 1 ? parts.map(p => `${p.label} ${pesos(p.amount).toFixed(2)}`).join(' + ') : parts[0]?.label ?? ''
  }
  const names = new Map(people.map(p => [p.id, firstName(p.fullName, p.email)]))

  // The senior and PWD columns are what a discount sales book needs. Only the
  // owner can export, so the full ID number is included here.
  const header = [
    'Date', 'Time', 'Receipt no.', 'Channel', 'Online', 'Customer', 'Items',
    'Discount type', 'Discount (PHP)', 'Service charge (PHP)', 'VAT-exempt sales (PHP)', 'Senior/PWD name', 'Senior/PWD ID no.',
    'Total (PHP)', 'Paid', 'Paid by', 'GCash ref', 'Rung up by', 'Note',
  ]
  const body: CsvCell[][] = rows.map(s => { const a = adjBy.get(s.id); return [
    localDay(s.soldAt, tz),
    s.soldAt.toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }),
    // Sales from before receipt numbering show their short id instead.
    receiptBy.has(s.id) ? formatReceiptNo(receiptBy.get(s.id)) : `ID ${s.id.slice(0, 8).toUpperCase()}`,
    CHANNEL[s.channel] ?? s.channel,
    s.isOnline,
    s.customerName ?? '',
    (itemsBy.get(s.id) ?? []).join('; '),
    a && a.kind !== 'none' ? DISCOUNT_LABEL[a.kind as DiscountKind] ?? a.kind : '',
    a ? pesos(a.regularDiscount + a.statutoryDiscount + a.vatRemoved) : '',
    a ? pesos(a.serviceCharge) : '',
    a?.vatExemptSales ? pesos(a.vatExemptSales) : '',
    a?.holderName ?? '',
    a?.holderIdNumber ?? '',
    pesos(s.total),
    s.isPaid,
    s.isPaid ? paidBy(s.id) : '',
    s.paymentRef ?? '',
    s.userId ? names.get(s.userId) ?? '' : '',
    s.note ?? '',
  ] })
  const total = rows.reduce((t, s) => t + s.total, 0)
  body.push([], ['Total', '', '', '', '', '', `${rows.length} sales`, '', '', '', '', '', '', pesos(total)])
  return toCsv(header, body)
}

async function expensesCsv(venue: Venue, r: ExportRange): Promise<string> {
  const rows = await db.select({
    expensedAt: expenses.expensedAt, category: expenses.category, vendor: expenses.vendor,
    amount: expenses.amount, note: expenses.note, isRecurring: expenses.isRecurring,
  }).from(expenses)
    .where(and(eq(expenses.venueId, venue.id), gte(expenses.expensedAt, r.from), sql`${expenses.expensedAt} <= ${r.to}`))
    .orderBy(asc(expenses.expensedAt))
    .limit(MAX_ROWS)
  const header = ['Date', 'Category', 'Vendor', 'Amount (PHP)', 'Recurring', 'Note']
  const body: CsvCell[][] = rows.map(e => [
    e.expensedAt, CATEGORY[e.category] ?? e.category, e.vendor ?? '', pesos(e.amount), e.isRecurring, e.note ?? '',
  ])
  body.push([], ['Total', '', `${rows.length} expenses`, pesos(rows.reduce((t, e) => t + e.amount, 0))])
  return toCsv(header, body)
}

async function dailyCsv(venue: Venue, r: ExportRange): Promise<string> {
  const tz = venue.timezone
  const [saleRows, expenseRows, payments, closes] = await Promise.all([
    db.select({ soldAt: sales.soldAt, total: sales.total, isPaid: sales.isPaid })
      .from(sales)
      .where(and(eq(sales.venueId, venue.id), gte(sales.soldAt, r.start), lt(sales.soldAt, r.end))),
    db.select({ day: expenses.expensedAt, amount: sql<string>`coalesce(sum(${expenses.amount}::bigint), 0)` })
      .from(expenses)
      .where(and(eq(expenses.venueId, venue.id), gte(expenses.expensedAt, r.from), sql`${expenses.expensedAt} <= ${r.to}`))
      .groupBy(expenses.expensedAt),
    paymentsBetween(venue.id, r),
    (async () => {
      try {
        return await db.select().from(dayCloses)
          .where(and(eq(dayCloses.venueId, venue.id), gte(dayCloses.businessDate, r.from), sql`${dayCloses.businessDate} <= ${r.to}`))
      } catch (e) {
        if (isMissingTable(e)) return []
        throw e
      }
    })(),
  ])

  type Day = { count: number; revenue: number; unpaid: number; paid: Record<PaymentMethod, number>; expenses: number }
  const days = new Map<string, Day>()
  const dayOf = (d: string) => {
    let row = days.get(d)
    if (!row) {
      row = { count: 0, revenue: 0, unpaid: 0, expenses: 0, paid: Object.fromEntries(PAYMENT_METHODS.map(m => [m, 0])) as Record<PaymentMethod, number> }
      days.set(d, row)
    }
    return row
  }
  for (const s of saleRows) {
    const d = dayOf(localDay(s.soldAt, tz))
    d.count++; d.revenue += s.total
    if (!s.isPaid) d.unpaid += s.total
  }
  for (const e of expenseRows) dayOf(e.day).expenses += Number(e.amount)
  for (const p of payments ?? []) {
    const m = (PAYMENT_METHODS as readonly string[]).includes(p.method) ? p.method as PaymentMethod : 'other'
    dayOf(localDay(p.paidAt, tz)).paid[m] += p.amount
  }
  const closeBy = new Map(closes.map(c => [c.businessDate, c]))

  const header = [
    'Date', 'Sales', 'Revenue (PHP)', 'Still unpaid (PHP)',
    ...PAYMENT_METHODS.map(m => `Received ${PAYMENT_LABEL[m]} (PHP)`),
    'Expenses (PHP)', 'Revenue less expenses (PHP)',
    'Drawer expected (PHP)', 'Drawer counted (PHP)', 'Drawer over/short (PHP)',
  ]
  const totals = { count: 0, revenue: 0, unpaid: 0, expenses: 0, paid: Object.fromEntries(PAYMENT_METHODS.map(m => [m, 0])) as Record<PaymentMethod, number>, diff: 0 }
  const body: CsvCell[][] = []
  for (const day of daysBetween(r.from, r.to)) {
    const d = days.get(day)
    const c = closeBy.get(day)
    if (!d && !c) continue
    const row = d ?? dayOf(day)
    totals.count += row.count; totals.revenue += row.revenue; totals.unpaid += row.unpaid; totals.expenses += row.expenses
    for (const m of PAYMENT_METHODS) totals.paid[m] += row.paid[m]
    if (c) totals.diff += c.difference
    body.push([
      day, row.count, pesos(row.revenue), pesos(row.unpaid),
      ...PAYMENT_METHODS.map(m => payments ? pesos(row.paid[m]) : ''),
      pesos(row.expenses), pesos(row.revenue - row.expenses),
      c ? pesos(c.expectedCash) : '', c ? pesos(c.countedCash) : '', c ? pesos(c.difference) : '',
    ])
  }
  body.push([], [
    'Total', totals.count, pesos(totals.revenue), pesos(totals.unpaid),
    ...PAYMENT_METHODS.map(m => payments ? pesos(totals.paid[m]) : ''),
    pesos(totals.expenses), pesos(totals.revenue - totals.expenses),
    '', '', closes.length ? pesos(totals.diff) : '',
  ])
  if (!payments) body.push([], ['Payment methods start saving after the database update.'])
  return toCsv(header, body)
}

// The senior citizen and PWD sales book: one line per discounted sale, with
// the ID used, and totals for each kind.
async function discountsCsv(venue: Venue, r: ExportRange): Promise<string> {
  const tz = venue.timezone
  const rows = await getDiscountBook(venue.id, r.start, r.end)
  const header = [
    'Date', 'Time', 'Receipt no.', 'Type', 'Name', 'ID no.', 'Card holders', 'Diners',
    'Gross (PHP)', 'VAT-exempt sales (PHP)', 'VAT removed (PHP)', '20% discount (PHP)', 'Paid (PHP)',
  ]
  if (rows === null) return toCsv(header, [['Senior and PWD discounts start saving after the database update.']])
  const body: CsvCell[][] = rows.map(x => [
    localDay(x.soldAt, tz),
    x.soldAt.toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }),
    x.receiptNo ? formatReceiptNo(x.receiptNo) : '',
    x.kind === 'senior' ? 'Senior citizen' : 'PWD',
    x.holderName, x.holderIdNumber, x.qualified, x.diners,
    pesos(x.gross), pesos(x.vatExemptSales), pesos(x.vatRemoved), pesos(x.discount), pesos(x.net),
  ])
  const t = bookTotals(rows)
  const line = (label: string, k: typeof t.all): CsvCell[] =>
    [label, '', '', '', '', '', '', `${k.count} sales`, pesos(k.gross), pesos(k.vatExemptSales), pesos(k.vatRemoved), pesos(k.discount), pesos(k.net)]
  body.push([], line('Senior citizen total', t.senior), line('PWD total', t.pwd), line('Total', t.all))
  return toCsv(header, body)
}

function slug(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'tenda'
}

export async function GET(req: NextRequest) {
  const { venue, dbUser } = await requireVenue()
  if (!canSeeFinancials(dbUser)) {
    return NextResponse.json({ error: 'Only the business owner can download reports.' }, { status: 403 })
  }
  const q = req.nextUrl.searchParams
  const kind = q.get('kind') as ExportKind
  if (!(EXPORT_KINDS as readonly string[]).includes(kind)) {
    return NextResponse.json({ error: 'Pick sales, expenses, daily totals or the senior and PWD book.' }, { status: 400 })
  }
  const range = parseExportRange({ month: q.get('month'), from: q.get('from'), to: q.get('to') }, venue.timezone)
  if ('error' in range) return NextResponse.json({ error: range.error }, { status: 400 })

  const csv = kind === 'sales' ? await salesCsv(venue, dbUser.accountId, range)
    : kind === 'expenses' ? await expensesCsv(venue, range)
    : kind === 'discounts' ? await discountsCsv(venue, range)
    : await dailyCsv(venue, range)

  const file = `${slug(venue.name)}-${kind}-${range.label}.csv`
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${file}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
