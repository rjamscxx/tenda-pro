import { z } from 'zod'
import { and, asc, desc, eq, gte, inArray, lt, lte, ne, not, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import {
  dayCloses, dishes, expenses, ingredients, saleItems, sales, suppliers, venues, wasteLogs,
} from '@/lib/db/schema'
import { zonedMidnight } from '@/lib/tz'
import { paymentTotals, isMissingTable } from '@/lib/queries/payments'
import { getZReading } from '@/lib/queries/zReading'
import { recipeCostByDish } from '@/lib/stock'
import type { PaymentTotals } from '@/lib/payments'
import { errorResult, jsonResult, type ToolDef, type ToolResult } from './protocol'
import { eachDay, pesos, rangeError, todayIn } from './dates'

/**
 * What Claude can look up, read-only, for the owner who connected it. Every
 * query is scoped to one venue of the connected account; a venue_id that
 * belongs to anyone else reads as not found. Amounts come back in pesos.
 */

export type Venue = typeof venues.$inferSelect

export interface ToolContext {
  accountId: string
  /** The connected account's venues, oldest first. Never empty. */
  venues: Venue[]
  now?: Date
}

interface Tool<S extends z.ZodType> {
  def: ToolDef
  schema: S
  run: (ctx: ToolContext, venue: Venue, args: z.infer<S>) => Promise<Record<string, unknown>>
  /** list_venues needs no venue. */
  noVenue?: boolean
}

// ── Shared input pieces ──────────────────────────────────────────────────────

const venueIdProp = {
  venue_id: {
    type: 'string',
    description: 'Which business to look at. Leave out to use the main one; list_venues shows the ids.',
  },
}

const rangeProps = {
  start_date: { type: 'string', description: 'First day, YYYY-MM-DD, on the business\'s own calendar (included).' },
  end_date:   { type: 'string', description: 'Last day, YYYY-MM-DD (included). Use the same day as start_date for one day.' },
}

const venueId = z.string().uuid('venue_id must be an id from list_venues.').optional()
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.')
const Range = z.object({ start_date: isoDay, end_date: isoDay, venue_id: venueId }).strict()
  .superRefine((v, c) => {
    const err = rangeError(v.start_date, v.end_date)
    if (err) c.addIssue({ code: 'custom', message: err })
  })

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

function def(name: string, title: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolDef {
  return {
    name, title, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    annotations: { title, ...READ_ONLY },
  }
}

/** [start, end) instants for venue-local days, both days included. */
function instants(v: Venue, start: string, end: string) {
  const tz = v.timezone || 'Asia/Manila'
  const [sy, sm, sd] = start.split('-').map(Number)
  const [ey, em, ed] = end.split('-').map(Number)
  return { from: zonedMidnight(tz, sy, sm - 1, sd), to: zonedMidnight(tz, ey, em - 1, ed + 1) }
}

/** A sale counts once it's real: every counter sale, and online orders once confirmed (as on the Z-reading). */
const counted = sql`not (${sales.isOnline} and not ${sales.isPaid})`

function inRange(v: Venue, start: string, end: string) {
  const { from, to } = instants(v, start, end)
  return and(eq(sales.venueId, v.id), gte(sales.soldAt, from), lt(sales.soldAt, to), counted)
}

function venueLabel(v: Venue) {
  return { venue: v.name, venue_id: v.id, currency: v.currency || 'PHP' }
}

function paymentsInPesos(t: PaymentTotals | null) {
  if (!t) return null
  return Object.fromEntries(Object.entries(t).map(([k, c]) => [k, pesos(c)]))
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null)

// ── Tools ────────────────────────────────────────────────────────────────────

const listVenues: Tool<z.ZodObject<Record<string, never>>> = {
  def: def('list_venues', 'List businesses',
    'The businesses (venues) on this Tenda Pro account, with each one\'s id, time zone, currency and today\'s date there. The first one is used when a tool is called without venue_id.',
    {}),
  schema: z.object({}).strict(),
  noVenue: true,
  async run(ctx) {
    return {
      venues: ctx.venues.map(v => ({
        venue_id: v.id,
        name: v.name,
        timezone: v.timezone,
        currency: v.currency,
        today: todayIn(v.timezone || 'Asia/Manila', ctx.now),
        vat_registered: v.vatRegistered,
        food_cost_target_pct: v.foodCostTarget,
        monthly_revenue_goal: pesos(v.monthlyRevenueGoal),
        online_ordering: v.onlineOrderingEnabled,
      })),
      default_venue_id: ctx.venues[0].id,
    }
  },
}

const salesSummary: Tool<typeof Range> = {
  def: def('get_sales_summary', 'Sales summary',
    'Revenue, number of sales and average sale for a date range, split by channel (dine-in, takeout, delivery) and by payment method (cash, GCash, Maya, card). Online orders count once confirmed. Payment methods are by the day the money came in, so a tab settled later counts on the day it was paid.',
    { ...rangeProps, ...venueIdProp }, ['start_date', 'end_date']),
  schema: Range,
  async run(_ctx, v, a) {
    const where = inRange(v, a.start_date, a.end_date)
    const { from, to } = instants(v, a.start_date, a.end_date)
    const [channels, [unpaid], payments] = await Promise.all([
      db.select({
        channel: sales.channel,
        count: sql<string>`count(*)`,
        total: sql<string>`coalesce(sum(${sales.total}::bigint), 0)`,
      }).from(sales).where(where).groupBy(sales.channel),
      db.select({ count: sql<string>`count(*)`, total: sql<string>`coalesce(sum(${sales.total}::bigint), 0)` })
        .from(sales).where(and(where, not(sales.isPaid))),
      paymentTotals(v.id, from.toISOString(), to.toISOString()),
    ])
    const revenue = channels.reduce((t, c) => t + Number(c.total), 0)
    const count = channels.reduce((t, c) => t + Number(c.count), 0)
    return {
      ...venueLabel(v),
      start_date: a.start_date,
      end_date: a.end_date,
      revenue: pesos(revenue),
      sales_count: count,
      average_sale: count > 0 ? pesos(revenue / count) : 0,
      by_channel: channels
        .map(c => ({ channel: c.channel, revenue: pesos(c.total), sales_count: Number(c.count) }))
        .sort((x, y) => y.revenue - x.revenue),
      by_payment_method: paymentsInPesos(payments),
      ...(payments ? {} : { payment_methods_note: 'Payment methods start showing once the database update for them has run.' }),
      still_unpaid: { sales_count: Number(unpaid.count), amount: pesos(unpaid.total) },
    }
  },
}

const DailyRange = Range.superRefine((v, c) => {
  if (rangeError(v.start_date, v.end_date, 92) && !rangeError(v.start_date, v.end_date)) {
    c.addIssue({ code: 'custom', message: 'Daily sales covers up to 92 days at a time. Ask for a shorter range.' })
  }
})

const dailySales: Tool<typeof DailyRange> = {
  def: def('get_daily_sales', 'Sales by day',
    'Revenue and number of sales for each day in a range (up to 92 days), including days with no sales. Good for trends and comparing weeks.',
    { ...rangeProps, ...venueIdProp }, ['start_date', 'end_date']),
  schema: DailyRange,
  async run(_ctx, v, a) {
    const tz = v.timezone || 'Asia/Manila'
    const rows = await db.select({
      day: sql<string>`to_char(${sales.soldAt} at time zone ${tz}, 'YYYY-MM-DD')`,
      count: sql<string>`count(*)`,
      total: sql<string>`coalesce(sum(${sales.total}::bigint), 0)`,
    }).from(sales).where(inRange(v, a.start_date, a.end_date)).groupBy(sql`1`).orderBy(sql`1`)
    const byDay = new Map(rows.map(r => [r.day, r]))
    const days = eachDay(a.start_date, a.end_date).map(d => {
      const r = byDay.get(d)
      return {
        date: d,
        weekday: new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
        revenue: pesos(r?.total ?? 0),
        sales_count: Number(r?.count ?? 0),
      }
    })
    const total = days.reduce((t, d) => t + d.revenue, 0)
    return { ...venueLabel(v), days, total_revenue: Math.round(total * 100) / 100 }
  },
}

const TopDishes = z.object({
  start_date: isoDay, end_date: isoDay, venue_id: venueId,
  limit: z.number().int().min(1).max(50).optional(),
  sort_by: z.enum(['quantity', 'revenue', 'profit']).optional(),
}).strict().superRefine((v, c) => {
  const err = rangeError(v.start_date, v.end_date)
  if (err) c.addIssue({ code: 'custom', message: err })
})

const topDishes: Tool<typeof TopDishes> = {
  def: def('get_top_dishes', 'Best-selling dishes',
    'Dishes ranked by quantity sold, revenue or profit over a date range, with each one\'s food cost (from the recipe cost saved at the time of sale) and profit.',
    {
      ...rangeProps, ...venueIdProp,
      limit: { type: 'integer', description: 'How many dishes, 1 to 50. Default 10.' },
      sort_by: { type: 'string', enum: ['quantity', 'revenue', 'profit'], description: 'Default quantity.' },
    }, ['start_date', 'end_date']),
  schema: TopDishes,
  async run(_ctx, v, a) {
    const qty = sql<string>`sum(${saleItems.qty})`
    const revenue = sql<string>`sum(${saleItems.qty}::bigint * ${saleItems.unitPrice})`
    const cost = sql<string>`sum(${saleItems.qty}::bigint * ${saleItems.unitCost})`
    const order = a.sort_by === 'revenue' ? revenue : a.sort_by === 'profit' ? sql`${revenue} - ${cost}` : qty
    const rows = await db.select({
      name: sql<string>`coalesce(${dishes.name}, 'Deleted dish')`,
      category: dishes.category,
      qty, revenue, cost,
    }).from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .leftJoin(dishes, eq(saleItems.dishId, dishes.id))
      .where(inRange(v, a.start_date, a.end_date))
      .groupBy(saleItems.dishId, dishes.name, dishes.category)
      .orderBy(desc(order))
      .limit(a.limit ?? 10)
    return {
      ...venueLabel(v),
      sorted_by: a.sort_by ?? 'quantity',
      dishes: rows.map(r => {
        const rev = Number(r.revenue), c = Number(r.cost)
        return {
          name: r.name,
          category: r.category,
          quantity_sold: Number(r.qty),
          revenue: pesos(rev),
          food_cost: pesos(c),
          profit: pesos(rev - c),
          food_cost_pct: pct(c, rev),
        }
      }),
    }
  },
}

async function expenseTotals(v: Venue, start: string, end: string) {
  const where = and(eq(expenses.venueId, v.id), gte(expenses.expensedAt, start), lte(expenses.expensedAt, end))
  const [byCategory, vendors] = await Promise.all([
    db.select({
      category: expenses.category,
      count: sql<string>`count(*)`,
      total: sql<string>`coalesce(sum(${expenses.amount}::bigint), 0)`,
    }).from(expenses).where(where).groupBy(expenses.category),
    db.select({
      vendor: expenses.vendor,
      total: sql<string>`coalesce(sum(${expenses.amount}::bigint), 0)`,
    }).from(expenses).where(and(where, sql`coalesce(${expenses.vendor}, '') <> ''`))
      .groupBy(expenses.vendor).orderBy(desc(sql`2`)).limit(10),
  ])
  const total = byCategory.reduce((t, c) => t + Number(c.total), 0)
  return { total, byCategory, vendors }
}

const expenseSummary: Tool<typeof Range> = {
  def: def('get_expenses', 'Expenses',
    'Total expenses for a date range, by category (ingredients, labor, rent, utilities, marketing, other) and the top vendors.',
    { ...rangeProps, ...venueIdProp }, ['start_date', 'end_date']),
  schema: Range,
  async run(_ctx, v, a) {
    const e = await expenseTotals(v, a.start_date, a.end_date)
    return {
      ...venueLabel(v),
      start_date: a.start_date,
      end_date: a.end_date,
      total: pesos(e.total),
      by_category: e.byCategory
        .map(c => ({ category: c.category, amount: pesos(c.total), entries: Number(c.count), share_pct: pct(Number(c.total), e.total) }))
        .sort((x, y) => y.amount - x.amount),
      top_vendors: e.vendors.map(r => ({ vendor: r.vendor, amount: pesos(r.total) })),
    }
  },
}

const profitSummary: Tool<typeof Range> = {
  def: def('get_profit_summary', 'Profit and food cost',
    'Profit and loss for a date range: revenue, food cost of what was sold (recipe cost at the time of sale) and food cost %, gross profit, expenses by category, waste, and net profit. Net profit is revenue minus recorded expenses, the same as the dashboard.',
    { ...rangeProps, ...venueIdProp }, ['start_date', 'end_date']),
  schema: Range,
  async run(_ctx, v, a) {
    const where = inRange(v, a.start_date, a.end_date)
    const [[s], [c], e, [w]] = await Promise.all([
      db.select({
        revenue: sql<string>`coalesce(sum(${sales.total}::bigint), 0)`,
        count: sql<string>`count(*)`,
      }).from(sales).where(where),
      db.select({ cogs: sql<string>`coalesce(sum(${saleItems.qty}::bigint * ${saleItems.unitCost}), 0)` })
        .from(saleItems).innerJoin(sales, eq(saleItems.saleId, sales.id)).where(where),
      expenseTotals(v, a.start_date, a.end_date),
      db.select({ total: sql<string>`coalesce(sum(${wasteLogs.estimatedCost}::bigint), 0)` })
        .from(wasteLogs)
        .where(and(eq(wasteLogs.venueId, v.id), gte(wasteLogs.wastedAt, a.start_date), lte(wasteLogs.wastedAt, a.end_date))),
    ])
    const revenue = Number(s.revenue), cogs = Number(c.cogs)
    const net = revenue - e.total
    return {
      ...venueLabel(v),
      start_date: a.start_date,
      end_date: a.end_date,
      revenue: pesos(revenue),
      sales_count: Number(s.count),
      food_cost: pesos(cogs),
      food_cost_pct: pct(cogs, revenue),
      food_cost_target_pct: v.foodCostTarget,
      gross_profit: pesos(revenue - cogs),
      expenses: pesos(e.total),
      expenses_by_category: Object.fromEntries(e.byCategory.map(c => [c.category, pesos(c.total)])),
      waste_cost: pesos(w.total),
      net_profit: pesos(net),
      net_margin_pct: pct(net, revenue),
      notes: 'Food cost comes from recipes, so dishes without a recipe count as zero cost. Ingredient purchases are an expense, so net profit does not subtract food cost a second time.',
    }
  },
}

const Menu = z.object({ venue_id: venueId, include_off_menu: z.boolean().optional() }).strict()

const menu: Tool<typeof Menu> = {
  def: def('get_menu', 'Menu and margins',
    'Every dish with its category, price, whether it is on the menu or sold out today, food cost from its recipe at today\'s ingredient prices, and margin.',
    { ...venueIdProp, include_off_menu: { type: 'boolean', description: 'Also list dishes taken off the menu. Default false.' } }),
  schema: Menu,
  async run(ctx, v, a) {
    const rows = await db.select().from(dishes)
      .where(a.include_off_menu ? eq(dishes.venueId, v.id) : and(eq(dishes.venueId, v.id), eq(dishes.isActive, true)))
      .orderBy(asc(dishes.category), asc(dishes.name))
      .limit(500)
    const costs = await recipeCostByDish(db as unknown as Parameters<typeof recipeCostByDish>[0], rows.map(d => d.id))
    const today = todayIn(v.timezone || 'Asia/Manila', ctx.now)
    return {
      ...venueLabel(v),
      dishes: rows.map(d => {
        const cost = costs.get(d.id)
        return {
          name: d.name,
          category: d.category,
          price: pesos(d.price),
          on_menu: d.isActive,
          sold_out_today: d.soldOutDate === today,
          has_recipe: cost !== undefined,
          food_cost: cost !== undefined ? pesos(cost) : null,
          food_cost_pct: cost !== undefined ? pct(cost, d.price) : null,
          profit_per_plate: cost !== undefined ? pesos(d.price - cost) : null,
        }
      }),
    }
  },
}

const VenueOnly = z.object({ venue_id: venueId }).strict()

const inventory: Tool<typeof VenueOnly> = {
  def: def('get_stock_alerts', 'Low stock',
    'Ingredients that are out of stock or at or below their low-stock level, with stock on hand, unit, cost and supplier.',
    venueIdProp),
  schema: VenueOnly,
  async run(_ctx, v) {
    const rows = await db.select({
      name: ingredients.name, unit: ingredients.unit, stock: ingredients.stockQty,
      threshold: ingredients.lowStockThreshold, cost: ingredients.costPerUnit, supplier: suppliers.name,
    }).from(ingredients)
      .leftJoin(suppliers, eq(ingredients.supplierId, suppliers.id))
      .where(eq(ingredients.venueId, v.id))
      .orderBy(asc(ingredients.name))
    const item = (r: typeof rows[number]) => ({
      name: r.name, unit: r.unit, stock: Number(r.stock), low_stock_level: Number(r.threshold),
      cost_per_unit: pesos(r.cost), supplier: r.supplier,
    })
    const out = rows.filter(r => Number(r.stock) <= 0)
    const low = rows.filter(r => Number(r.stock) > 0 && Number(r.threshold) > 0 && Number(r.stock) <= Number(r.threshold))
    return {
      ...venueLabel(v),
      ingredients_tracked: rows.length,
      out_of_stock: out.map(item),
      low_stock: low.map(item),
    }
  },
}

const ZDay = z.object({ date: isoDay, venue_id: venueId }).strict()

const zReading: Tool<typeof ZDay> = {
  def: def('get_z_reading', 'End-of-day Z-reading',
    'The end-of-day Z-reading for one day: receipt numbers used, sales, voids, VAT breakdown, discounts (senior, PWD, regular), payments by method, unpaid tabs, the running grand total and the cash drawer count if the day was closed. Uses the Philippine business day.',
    { date: { type: 'string', description: 'The day, YYYY-MM-DD. Today or earlier.' }, ...venueIdProp }, ['date']),
  schema: ZDay,
  async run(ctx, v, a) {
    const today = todayIn('Asia/Manila', ctx.now)
    const err = rangeError(a.date, a.date)
    if (err) throw new ToolInputError(err)
    if (a.date > today) throw new ToolInputError(`${a.date} hasn't happened yet. Today is ${today}.`)
    const z = await getZReading(v.id, a.date, v.vatRegistered)
    const adj = z.adjustments
    return {
      ...venueLabel(v),
      date: z.date,
      receipts: z.receipts,
      voids: z.voids ? { count: z.voids.count, amount: pesos(z.voids.total) } : null,
      sales: { count: z.sales.count, net: pesos(z.sales.net), gross: pesos(z.sales.gross) },
      by_channel: z.byChannel.map(c => ({ channel: c.channel, count: c.count, amount: pesos(c.total) })),
      vat: { vatable_sales: pesos(z.vat.vatable), vat: pesos(z.vat.vat), vat_exempt_sales: pesos(z.vat.exempt), non_vat_sales: pesos(z.vat.nonVat) },
      discounts: adj ? {
        regular: { count: adj.regular.count, amount: pesos(adj.regular.total) },
        senior: { count: adj.senior.count, amount: pesos(adj.senior.total) },
        pwd: { count: adj.pwd.count, amount: pesos(adj.pwd.total) },
        service_charge: { count: adj.service.count, amount: pesos(adj.service.total) },
      } : null,
      payments: paymentsInPesos(z.payments),
      unpaid: { count: z.unpaid.count, amount: pesos(z.unpaid.total) },
      grand_total: { beginning: pesos(z.grandTotal.beginning), ending: pesos(z.grandTotal.ending) },
      drawer_close: z.close ? {
        opening_float: pesos(z.close.openingFloat),
        cash_sales: pesos(z.close.cashSales),
        cash_paid_out: pesos(z.close.cashOut),
        expected_cash: pesos(z.close.expectedCash),
        counted_cash: pesos(z.close.countedCash),
        over_short: pesos(z.close.difference),
        note: z.close.note,
      } : null,
    }
  },
}

const dayCloseList: Tool<typeof Range> = {
  def: def('get_day_closes', 'Cash drawer closes',
    'Each closed day in a range: expected cash, counted cash and whether the drawer was over or short, plus that day\'s totals by payment method. Days not closed are listed too.',
    { ...rangeProps, ...venueIdProp }, ['start_date', 'end_date']),
  schema: Range,
  async run(_ctx, v, a) {
    let rows: (typeof dayCloses.$inferSelect)[]
    try {
      rows = await db.select().from(dayCloses)
        .where(and(eq(dayCloses.venueId, v.id), gte(dayCloses.businessDate, a.start_date), lte(dayCloses.businessDate, a.end_date)))
        .orderBy(asc(dayCloses.businessDate))
    } catch (e) {
      if (isMissingTable(e)) return { ...venueLabel(v), closes: [], note: 'Drawer counts start once the database update for them has run.' }
      throw e
    }
    const closed = new Set(rows.map(r => r.businessDate))
    const totalDiff = rows.reduce((t, r) => t + r.difference, 0)
    return {
      ...venueLabel(v),
      closes: rows.map(r => ({
        date: r.businessDate,
        expected_cash: pesos(r.expectedCash),
        counted_cash: pesos(r.countedCash),
        over_short: pesos(r.difference),
        payments: Object.fromEntries(Object.entries(r.paymentTotals ?? {}).map(([k, c]) => [k, pesos(c)])),
        note: r.note,
      })),
      net_over_short: pesos(totalDiff),
      days_not_closed: eachDay(a.start_date, a.end_date).filter(d => !closed.has(d)),
    }
  },
}

const openOrders: Tool<typeof VenueOnly> = {
  def: def('get_open_orders', 'Open tabs and orders',
    'What is still open right now: unpaid tabs (utang), online orders waiting for the owner to confirm the GCash payment, and orders still in the kitchen. Shows up to 50 of each with their items.',
    venueIdProp),
  schema: VenueOnly,
  async run(ctx, v) {
    const pick = {
      id: sales.id, soldAt: sales.soldAt, total: sales.total, channel: sales.channel,
      customer: sales.customerName, note: sales.note, kitchen: sales.kitchenStatus, isOnline: sales.isOnline,
    }
    const [tabs, online, kitchen, [tabTotals]] = await Promise.all([
      db.select(pick).from(sales).where(and(eq(sales.venueId, v.id), eq(sales.isPaid, false), eq(sales.isOnline, false)))
        .orderBy(asc(sales.soldAt)).limit(50),
      db.select(pick).from(sales).where(and(eq(sales.venueId, v.id), eq(sales.isPaid, false), eq(sales.isOnline, true)))
        .orderBy(asc(sales.soldAt)).limit(50),
      db.select(pick).from(sales).where(and(eq(sales.venueId, v.id), ne(sales.kitchenStatus, 'served')))
        .orderBy(asc(sales.soldAt)).limit(50),
      db.select({ count: sql<string>`count(*)`, total: sql<string>`coalesce(sum(${sales.total}::bigint), 0)` })
        .from(sales).where(and(eq(sales.venueId, v.id), eq(sales.isPaid, false), eq(sales.isOnline, false))),
    ])
    const ids = [...new Set([...tabs, ...online, ...kitchen].map(s => s.id))]
    const items = ids.length ? await db.select({
      saleId: saleItems.saleId, qty: saleItems.qty, name: sql<string>`coalesce(${dishes.name}, 'Deleted dish')`,
    }).from(saleItems).leftJoin(dishes, eq(saleItems.dishId, dishes.id)).where(inArray(saleItems.saleId, ids)) : []
    const bySale = new Map<string, { name: string; qty: number }[]>()
    for (const i of items) bySale.set(i.saleId, [...(bySale.get(i.saleId) ?? []), { name: i.name, qty: i.qty }])
    const now = (ctx.now ?? new Date()).getTime()
    const shape = (s: typeof tabs[number]) => ({
      placed_at: s.soldAt.toISOString(),
      minutes_ago: Math.max(0, Math.round((now - s.soldAt.getTime()) / 60_000)),
      customer: s.customer,
      channel: s.channel,
      total: pesos(s.total),
      kitchen_status: s.kitchen,
      items: bySale.get(s.id) ?? [],
      note: s.note,
    })
    return {
      ...venueLabel(v),
      open_tabs: { count: Number(tabTotals.count), amount: pesos(tabTotals.total), oldest_first: tabs.map(shape) },
      online_orders_to_confirm: online.map(shape),
      in_kitchen: kitchen.map(shape),
    }
  },
}

const waste: Tool<typeof Range> = {
  def: def('get_waste', 'Waste',
    'Food thrown away in a date range: total cost, by reason (spoilage, overcooked, dropped, expired) and the ingredients wasted most.',
    { ...rangeProps, ...venueIdProp }, ['start_date', 'end_date']),
  schema: Range,
  async run(_ctx, v, a) {
    const where = and(eq(wasteLogs.venueId, v.id), gte(wasteLogs.wastedAt, a.start_date), lte(wasteLogs.wastedAt, a.end_date))
    const [byReason, top] = await Promise.all([
      db.select({ reason: wasteLogs.reason, total: sql<string>`coalesce(sum(${wasteLogs.estimatedCost}::bigint), 0)`, count: sql<string>`count(*)` })
        .from(wasteLogs).where(where).groupBy(wasteLogs.reason),
      db.select({
        name: wasteLogs.ingredientName, unit: wasteLogs.unit,
        qty: sql<string>`sum(${wasteLogs.qty})`, total: sql<string>`coalesce(sum(${wasteLogs.estimatedCost}::bigint), 0)`,
      }).from(wasteLogs).where(where).groupBy(wasteLogs.ingredientName, wasteLogs.unit).orderBy(desc(sql`4`)).limit(10),
    ])
    const total = byReason.reduce((t, r) => t + Number(r.total), 0)
    return {
      ...venueLabel(v),
      total_cost: pesos(total),
      by_reason: byReason.map(r => ({ reason: r.reason, cost: pesos(r.total), entries: Number(r.count) })).sort((x, y) => y.cost - x.cost),
      top_ingredients: top.map(r => ({ name: r.name, quantity: Number(r.qty), unit: r.unit, cost: pesos(r.total) })),
    }
  },
}

// ── Registry ─────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ALL: Tool<any>[] = [
  listVenues, salesSummary, dailySales, topDishes, profitSummary, expenseSummary,
  menu, inventory, zReading, dayCloseList, openOrders, waste,
]

export const MCP_TOOLS: ToolDef[] = ALL.map(t => t.def)

export class ToolInputError extends Error {}

/** Checks the arguments, finds the venue on this account, and runs the tool. */
export async function runMcpTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<{ result: ToolResult; venueId: string | null; error: string | null }> {
  const tool = ALL.find(t => t.def.name === name)
  if (!tool) return { result: errorResult(`Unknown tool: ${name}`), venueId: null, error: 'unknown tool' }

  const parsed = tool.schema.safeParse(args)
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i: z.core.$ZodIssue) => (i.path.length ? `${i.path.join('.')}: ` : '') + i.message).join(' ')
    return { result: errorResult(msg), venueId: null, error: 'bad input' }
  }
  const input = parsed.data as { venue_id?: string }

  let venue = ctx.venues[0]
  if (!tool.noVenue && input.venue_id) {
    const found = ctx.venues.find(v => v.id === input.venue_id)
    if (!found) return { result: errorResult('No business with that venue_id on this account. Call list_venues for the ids.'), venueId: null, error: 'venue not found' }
    venue = found
  }

  try {
    const data = await tool.run(ctx, venue, parsed.data)
    return { result: jsonResult(data), venueId: tool.noVenue ? null : venue.id, error: null }
  } catch (e) {
    if (e instanceof ToolInputError) return { result: errorResult(e.message), venueId: venue.id, error: 'bad input' }
    throw e
  }
}
