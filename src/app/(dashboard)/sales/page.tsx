import { canSeeFinancials } from '@/lib/permissions'
import { db } from '@/lib/db'
import { sales, dishes, saleItems } from '@/lib/db/schema'
import { eq, desc, and, asc, inArray, gte, sql } from 'drizzle-orm'
import { requireVenue } from '@/lib/queries/auth'
import { zonedParts, zonedMidnight } from '@/lib/tz'
import { teamNames } from '@/lib/queries/team'
import { methodsForSales } from '@/lib/queries/payments'
import { receiptNumbersFor } from '@/lib/queries/receipts'
import { adjustmentsFor } from '@/lib/queries/adjustments'
import { isStatutory, maskId, type DiscountKind } from '@/lib/discounts'
import SalesClient from './SalesClient'

export const metadata = { title: 'Sales — Tenda Pro' }

const PERIOD_VALUES = ['today', 'week', 'month', 'all'] as const
type Period = typeof PERIOD_VALUES[number]

// The list shows this many sales at first and grows by the same step, so a
// venue with years of history never sends every sale to the browser at once.
const PAGE_SIZE = 50
const MAX_ROWS  = 2000

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; show?: string }>
}) {
  const { venue, dbUser } = await requireVenue()
  // Food cost only reaches the owner's browser.
  const showFin = canSeeFinancials(dbUser)
  const params = await searchParams
  const period: Period = (PERIOD_VALUES as readonly string[]).includes(params.period ?? '')
    ? params.period as Period
    : 'month'
  const requested = Number.parseInt(params.show ?? '', 10)
  const show = Number.isFinite(requested)
    ? Math.min(MAX_ROWS, Math.max(PAGE_SIZE, Math.ceil(requested / PAGE_SIZE) * PAGE_SIZE))
    : PAGE_SIZE

  // Start of the chosen period at the venue's own midnight.
  const tz = venue.timezone
  const now = zonedParts(new Date(), tz)
  const since = period === 'today' ? zonedMidnight(tz, now.year, now.month, now.day)
    : period === 'week'  ? zonedMidnight(tz, now.year, now.month, now.day - 6)
    : period === 'month' ? zonedMidnight(tz, now.year, now.month, 1)
    : null
  const inPeriod = since
    ? and(eq(sales.venueId, venue.id), gte(sales.soldAt, since))
    : eq(sales.venueId, venue.id)

  const [salesRowsPlusOne, dishRows, pendingRows, periodTotals, openTabs, anySale, names] = await Promise.all([
    db.select().from(sales).where(inPeriod).orderBy(desc(sales.soldAt)).limit(show + 1),
    db.query.dishes.findMany({
      where: and(eq(dishes.venueId, venue.id), eq(dishes.isActive, true)),
      with: { recipeItems: { with: { ingredient: true } } },
      orderBy: [asc(dishes.category), asc(dishes.name)],
    }),
    // Pending online orders awaiting GCash confirmation — newest first.
    db.select()
      .from(sales)
      .where(and(eq(sales.venueId, venue.id), eq(sales.isOnline, true), eq(sales.isPaid, false)))
      .orderBy(desc(sales.soldAt)),
    // Totals for the whole period by channel and paid status, so the header
    // stays exact even when only the newest sales are listed.
    db.select({
      channel: sales.channel,
      isPaid:  sales.isPaid,
      count:   sql<string>`count(*)`,
      total:   sql<string>`coalesce(sum(${sales.total}::bigint), 0)`,
    }).from(sales).where(inPeriod).groupBy(sales.channel, sales.isPaid),
    // Every open counter tab, whatever its date. "Settle all" marks these paid.
    db.select({
      count: sql<string>`count(*)`,
      total: sql<string>`coalesce(sum(${sales.total}::bigint), 0)`,
    }).from(sales).where(and(eq(sales.venueId, venue.id), eq(sales.isPaid, false), eq(sales.isOnline, false))),
    // Whether the venue has ever logged a sale, for the first-run empty state.
    db.select({ id: sales.id }).from(sales).where(eq(sales.venueId, venue.id)).limit(1),
    // Who rang up each sale, shown only when more than one person uses the account.
    teamNames(dbUser.accountId),
  ])
  const hasMore   = salesRowsPlusOne.length > show
  const salesRows = hasMore ? salesRowsPlusOne.slice(0, show) : salesRowsPlusOne

  // Items for pending online orders, joined to dish names.
  const pendingItemRows = pendingRows.length > 0
    ? await db
        .select({
          saleId:   saleItems.saleId,
          itemId:   saleItems.id,
          dishName: dishes.name,
          qty:      saleItems.qty,
        })
        .from(saleItems)
        .leftJoin(dishes, eq(dishes.id, saleItems.dishId))
        .where(inArray(saleItems.saleId, pendingRows.map(s => s.id)))
    : []
  const pendingItemsBySale = new Map<string, typeof pendingItemRows>()
  for (const row of pendingItemRows) {
    if (!pendingItemsBySale.has(row.saleId)) pendingItemsBySale.set(row.saleId, [])
    pendingItemsBySale.get(row.saleId)!.push(row)
  }

  const pendingOrders = pendingRows.map(s => ({
    id:            s.id,
    channel:       s.channel,
    total:         s.total,
    note:          s.note,
    customerName:  s.customerName,
    customerPhone: s.customerPhone,
    paymentRef:    s.paymentRef,
    soldAt:        s.soldAt.toISOString(),
    items: (pendingItemsBySale.get(s.id) ?? []).map(i => ({
      id:       i.itemId,
      dishName: i.dishName,
      qty:      i.qty,
    })),
  }))

  // Fetch all sale items in one join so each row can render its breakdown
  // inline without an additional click.
  const itemRows = salesRows.length > 0
    ? await db
        .select({
          saleId:    saleItems.saleId,
          itemId:    saleItems.id,
          dishId:    saleItems.dishId,
          dishName:  dishes.name,
          qty:       saleItems.qty,
          unitPrice: saleItems.unitPrice,
          unitCost:  saleItems.unitCost,
        })
        .from(saleItems)
        .leftJoin(dishes, eq(dishes.id, saleItems.dishId))
        .where(inArray(saleItems.saleId, salesRows.map(s => s.id)))
    : []
  // How each listed sale was paid, for the small method pill on paid rows.
  const [methodsBySale, receiptBySale, adjBySale] = await Promise.all([
    methodsForSales(venue.id, salesRows.map(s => s.id)),
    receiptNumbersFor(venue.id, salesRows.map(s => s.id)),
    adjustmentsFor(venue.id, salesRows.map(s => s.id)),
  ])
  const itemsBySale = new Map<string, typeof itemRows>()
  for (const row of itemRows) {
    if (!itemsBySale.has(row.saleId)) itemsBySale.set(row.saleId, [])
    itemsBySale.get(row.saleId)!.push(row)
  }

  const data = salesRows.map(s => {
    const items = itemsBySale.get(s.id) ?? []
    return {
      id:           s.id,
      channel:      s.channel,
      total:        s.total,
      note:         s.note,
      customerName: s.customerName,
      soldBy:       s.userId ? names.get(s.userId) ?? null : null,
      soldAt:       s.soldAt,
      isPaid:       s.isPaid,
      isOnline:     s.isOnline,
      paymentMethod: methodsBySale.get(s.id)?.[0] ?? null,
      paidWith:     methodsBySale.get(s.id) ?? [],
      receiptNo:    receiptBySale.get(s.id) ?? null,
      // A POS discount or service charge: editing keeps the items as rung up.
      adjusted:     (() => {
        const a = adjBySale.get(s.id)
        return !!a && (a.regularDiscount + a.statutoryDiscount + a.vatRemoved + a.serviceCharge) > 0
      })(),
      // Senior or PWD sales show the ID's last four digits only.
      statutory:    (() => {
        const a = adjBySale.get(s.id)
        return a && isStatutory(a.kind as DiscountKind)
          ? { kind: a.kind as 'senior' | 'pwd', idTail: maskId(a.holderIdNumber) }
          : null
      })(),
      items: items.map(i => ({
        id:        i.itemId,
        dishId:    i.dishId,
        dishName:  i.dishName,
        qty:       i.qty,
        unitPrice: i.unitPrice,
        unitCost:  showFin ? i.unitCost : 0,
      })),
    }
  })

  // Precompute food cost per dish from recipe
  const dishOptions = dishRows.map(d => {
    const cost = d.recipeItems
      .filter(ri => ri.ingredient != null)
      .reduce((sum, ri) => sum + Number(ri.qty) * ri.ingredient!.costPerUnit, 0)
    return {
      id:          d.id,
      name:        d.name,
      category:    d.category,
      price:       d.price,
      foodCost:    showFin ? Math.round(cost) : 0,
      soldOutDate: d.soldOutDate ?? null,
    }
  })

  return (
    <div className="flex flex-col h-full">
      <SalesClient
        sales={data}
        dishes={dishOptions}
        pendingOrders={pendingOrders}
        period={period}
        shown={show}
        hasMore={hasMore}
        pageSize={PAGE_SIZE}
        periodTotals={periodTotals.map(t => ({ channel: t.channel, isPaid: t.isPaid, count: Number(t.count), total: Number(t.total) }))}
        hasAnySales={anySale.length > 0}
        openTabs={{ count: Number(openTabs[0]?.count ?? 0), total: Number(openTabs[0]?.total ?? 0) }}
      />
    </div>
  )
}
