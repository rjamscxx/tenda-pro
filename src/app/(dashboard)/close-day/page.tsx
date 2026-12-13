import { requireVenue } from '@/lib/queries/auth'
import { canSeeFinancials } from '@/lib/permissions'
import { getTodayKpi } from '@/lib/queries/todayKpi'
import { paymentTotals } from '@/lib/queries/payments'
import { getDayCloses, manilaDayBounds, type DayCloseRow } from '@/lib/queries/dayClose'
import { teamNames } from '@/lib/queries/team'
import { firstName } from '@/lib/people'
import { emptyTotals } from '@/lib/payments'
import DrawerCard, { type SavedClose } from './DrawerCard'
import { db } from '@/lib/db'
import { sales, saleItems, expenses, wasteLogs, dishes } from '@/lib/db/schema'
import { and, eq, sql, desc } from 'drizzle-orm'
import CloseDayClient from './CloseDayClient'

export const metadata = { title: 'Close Day — Tenda Pro' }

export default async function CloseDayPage() {
  const { venue, dbUser } = await requireVenue()
  const owner = canSeeFinancials(dbUser)
  const { today: businessDate, startIso, endIso } = manilaDayBounds()
  const [payments, closes, names] = await Promise.all([
    paymentTotals(venue.id, startIso, endIso),
    getDayCloses(venue.id, businessDate),
    teamNames(dbUser.accountId),
  ])
  const ready = payments !== null && closes !== null
  const toSaved = (c: DayCloseRow): SavedClose => ({
    openingFloat: c.openingFloat, cashOut: c.cashOut, countedCash: c.countedCash,
    expectedCash: c.expectedCash, difference: c.difference, note: c.note,
    closedBy: c.closedBy ? firstName(names.get(c.closedBy) ?? '') || null : null,
    closedAt: c.closedAt.toISOString(),
  })
  const saved = closes?.todayClose ? toSaved(closes.todayClose) : null
  // Most places leave the same float in the drawer each day.
  const defaultFloat = closes?.todayClose?.openingFloat ?? closes?.earlier[0]?.openingFloat ?? 0

  // Staff count the drawer, blind; the day's money is the owner's to see.
  if (!owner) {
    return (
      <div className="p-4 sm:p-6 max-w-3xl mx-auto w-full space-y-5">
        <div className="card-enter card-d0 glass rounded-xl px-5 py-4">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-accent">Close of day</p>
          <h1 className="text-xl font-semibold text-ink tracking-tight">{venue.name}</h1>
          <p className="text-sm text-ink-3 mt-0.5">Count the drawer and save it. The owner sees the result.</p>
        </div>
        <DrawerCard ready={ready} isOwner={false} cashSales={null} defaultFloat={defaultFloat} saved={saved} />
      </div>
    )
  }

  const k = await getTodayKpi(venue.id)

  const today = k.today
  const todayStart = new Date(`${today}T00:00:00+08:00`)
  const tomorrowStart = new Date(todayStart.getTime() + 86_400_000)
  const todayStartIso = todayStart.toISOString()
  const tomorrowStartIso = tomorrowStart.toISOString()

  const [topSellers, todayExpenseRows, todayWasteRows, openTabs] = await Promise.all([
    db.select({
      dishName: dishes.name,
      qty:      sql<string>`sum(${saleItems.qty})::int`,
      revenue:  sql<string>`sum(${saleItems.qty} * ${saleItems.unitPrice})::int`,
    })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .innerJoin(dishes, eq(saleItems.dishId, dishes.id))
      .where(and(
        eq(sales.venueId, venue.id),
        sql`${sales.soldAt} >= ${todayStartIso}`,
        sql`${sales.soldAt} <  ${tomorrowStartIso}`,
      ))
      .groupBy(dishes.name)
      .orderBy(desc(sql`sum(${saleItems.qty})`))
      .limit(5),

    db.select({
      id: expenses.id, category: expenses.category, amount: expenses.amount,
      vendor: expenses.vendor, note: expenses.note,
    })
      .from(expenses)
      .where(and(eq(expenses.venueId, venue.id), eq(expenses.expensedAt, today)))
      .orderBy(desc(expenses.amount)),

    db.select({
      id: wasteLogs.id, ingredientName: wasteLogs.ingredientName,
      qty: wasteLogs.qty, unit: wasteLogs.unit, reason: wasteLogs.reason,
      estimatedCost: wasteLogs.estimatedCost,
    })
      .from(wasteLogs)
      .where(and(eq(wasteLogs.venueId, venue.id), eq(wasteLogs.wastedAt, today)))
      .orderBy(desc(wasteLogs.estimatedCost))
      .catch(() => []),

    db.select({
      id: sales.id, soldAt: sales.soldAt, total: sales.total,
      customerName: sales.customerName, note: sales.note, channel: sales.channel,
    })
      .from(sales)
      .where(and(
        eq(sales.venueId, venue.id),
        eq(sales.isPaid, false),
        sql`${sales.soldAt} >= ${todayStartIso}`,
        sql`${sales.soldAt} <  ${tomorrowStartIso}`,
      ))
      .orderBy(sales.soldAt),
  ])

  return (
    <CloseDayClient
      venueName={venue.name}
      ownerEmail={null /* server resolves from current auth user */}
      ownerName={dbUser.fullName}
      today={today}
      kpi={k}
      topSellers={topSellers.map(t => ({ dishName: t.dishName, qty: Number(t.qty), revenue: Number(t.revenue) }))}
      expenses={todayExpenseRows}
      waste={todayWasteRows}
      drawer={<DrawerCard ready={ready} isOwner cashSales={payments?.cash ?? 0} defaultFloat={defaultFloat} saved={saved} />}
      payments={payments ?? emptyTotals()}
      paymentsReady={payments !== null}
      recentCloses={(closes?.earlier ?? []).map(c => ({ date: c.businessDate, ...toSaved(c) }))}
      openTabs={openTabs.map(t => ({
        id: t.id, soldAt: t.soldAt.toISOString(), total: t.total,
        customerName: t.customerName, note: t.note, channel: t.channel,
      }))}
    />
  )
}
