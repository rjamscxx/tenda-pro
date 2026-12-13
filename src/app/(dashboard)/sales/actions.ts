'use server'

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { sales, saleItems, ingredients, dishes, auditLogs } from '@/lib/db/schema'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { requireVenue } from '@/lib/queries/auth'
import { canSeeFinancials, ownerOnlyError } from '@/lib/permissions'
import { ingredientUsage, netStockChange, recipeCostByDish } from '@/lib/stock'
import { z } from 'zod'
import { PAYMENT_METHODS, MAX_SPLIT, checkSplit, refitSplit, type PaymentMethod, type PaymentPart } from '@/lib/payments'
import { issueReceipt, voidReceipt } from '@/lib/queries/receipts'
import { recordPayment, clearPayments, isMissingTable } from '@/lib/queries/payments'
import { salePayments } from '@/lib/db/schema'

const MAX_LINES = 100

const SaleSchema = z.object({
  channel:       z.enum(['dine_in', 'takeout', 'delivery', 'other']),
  total:         z.number().int().positive('Enter a valid amount.').max(100_000_000),
  note:          z.string().max(500).default(''),
  items:         z.array(z.object({
    dishId:    z.string().uuid(),
    qty:       z.number().int().min(1).max(1000),
    unitPrice: z.number().int().min(0),
    // Ignored: the server works out each line's food cost from the recipe.
    // Still accepted so an open tab from an older page can submit.
    unitCost:  z.number().int().min(0).optional(),
  })).max(MAX_LINES, 'That order has too many lines.'),
  isPaid:        z.boolean().optional(),
  customerName:  z.string().max(80).optional(),
  sendToKitchen: z.boolean().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  // A bill paid with more than one method. Must add up to the total.
  payments:      z.array(z.object({
    method: z.enum(PAYMENT_METHODS),
    amount: z.number().int(),
  })).max(MAX_SPLIT).optional(),
})

interface OrderItem {
  dishId: string
  qty: number
  unitPrice: number  // cents
  unitCost?: number  // ignored; the server costs each line from the recipe
}

interface SaleInput {
  channel: 'dine_in' | 'takeout' | 'delivery' | 'other'
  total: number
  note: string
  items: OrderItem[]
  isPaid?: boolean        // defaults true (most sales paid immediately); false = open tab
  customerName?: string   // for "calling out the order" UX, optional
  sendToKitchen?: boolean // POS sets true for dine_in/takeout — surfaces on /kds
  paymentMethod?: PaymentMethod // how a paid sale was paid; defaults to cash
  payments?: PaymentPart[]      // a split bill; overrides paymentMethod
}

export async function logSale(raw: SaleInput): Promise<{ error?: string; saleId?: string; receiptNo?: number | null }> {
  const { dbUser, venue } = await requireVenue()
  const parsed = SaleSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the sale and try again.' }
  const input = parsed.data
  const paid = input.isPaid ?? true

  let parts: PaymentPart[] = [{ method: input.paymentMethod ?? 'cash', amount: input.total }]
  if (paid && input.payments && input.payments.length > 0) {
    const split = checkSplit(input.payments, input.total)
    if ('error' in split) return { error: split.error }
    parts = split.parts
  }

  // Only dishes from this venue can be sold here.
  if (input.items.length > 0) {
    const ids = [...new Set(input.items.map(i => i.dishId))]
    const owned = await db.select({ id: dishes.id }).from(dishes)
      .where(and(eq(dishes.venueId, venue.id), inArray(dishes.id, ids)))
    if (owned.length !== ids.length) return { error: 'One of those dishes was not found. Refresh and try again.' }
  }

  const saved = await db.transaction(async tx => {
    const [saleRow] = await tx
      .insert(sales)
      .values({
        venueId:        venue.id,
        userId:         dbUser.id,
        channel:        input.channel,
        total:          input.total,
        note:           input.note.trim() || null,
        customerName:   input.customerName?.trim() || null,
        isPaid:         input.isPaid ?? true,
        kitchenStatus:  input.sendToKitchen ? 'new' : 'served',
      })
      .returning({ id: sales.id })

    if (paid) {
      for (const part of parts) {
        const ok = await recordPayment(tx, {
          venueId: venue.id, saleId: saleRow.id, method: part.method, amount: part.amount, userId: dbUser.id,
        })
        if (!ok) break // payments table not there yet
      }
    }

    const receiptNo = await issueReceipt(tx, venue.id, saleRow.id)

    if (input.items.length > 0) {
      const costs = await recipeCostByDish(tx, input.items.map(i => i.dishId))
      await tx.insert(saleItems).values(
        input.items.map(item => ({
          saleId:    saleRow.id,
          dishId:    item.dishId,
          qty:       item.qty,
          unitPrice: item.unitPrice,
          unitCost:  costs.get(item.dishId) ?? 0,
        }))
      )

      // Auto-deduct ingredients from stock for each dish sold
      const deductions = await ingredientUsage(tx, input.items)
      for (const [ingredientId, deduction] of deductions) {
        await tx
          .update(ingredients)
          .set({
            stockQty:  sql`GREATEST('0'::numeric, ${ingredients.stockQty}::numeric - ${String(deduction)}::numeric)`,
            updatedAt: new Date(),
          })
          .where(and(eq(ingredients.id, ingredientId), eq(ingredients.venueId, venue.id)))
      }
    }
    return { saleId: saleRow.id, receiptNo }
  })

  revalidatePath('/sales')
  revalidatePath('/inventory')
  revalidatePath('/dashboard')
  return saved
}

const EditSaleSchema = SaleSchema.pick({ channel: true, total: true, note: true, items: true, isPaid: true, paymentMethod: true }).extend({
  // true keeps the sale's existing item lines and stock as they are, for a
  // sale whose dishes were since deleted from the menu.
  keepItems: z.boolean().optional(),
})

type EditSaleInput = Pick<SaleInput, 'channel' | 'total' | 'note' | 'items' | 'isPaid' | 'paymentMethod'> & { keepItems?: boolean }

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** The sale's payment rows, or [] if there are none or the table isn't there yet. */
async function paymentsOf(tx: Tx, saleId: string) {
  try {
    return await tx.transaction(sp => sp.select({ method: salePayments.method, amount: salePayments.amount, paidAt: salePayments.paidAt })
      .from(salePayments).where(eq(salePayments.saleId, saleId)).orderBy(salePayments.paidAt))
  } catch (e) {
    if (isMissingTable(e)) return []
    throw e
  }
}

/**
 * Keeps a sale's payment in step with an edit. Going unpaid removes it; going
 * paid records it now. An already-paid sale keeps its payment date, so fixing
 * last week's sale never moves money into today's drawer. A sale paid before
 * payment tracking gets a row only when the owner picks a method, dated when
 * it was sold.
 */
async function syncPaymentAfterEdit(tx: Tx, p: {
  venueId: string; saleId: string; userId: string; soldAt: Date
  wasPaid: boolean; nowPaid: boolean; total: number; method?: PaymentMethod
}) {
  if (!p.nowPaid) {
    if (p.wasPaid) await clearPayments(tx, p.saleId)
    return
  }
  const existing = await paymentsOf(tx, p.saleId)
  if (!p.wasPaid) {
    await clearPayments(tx, p.saleId)
    await recordPayment(tx, { venueId: p.venueId, saleId: p.saleId, method: p.method ?? 'cash', amount: p.total, userId: p.userId })
    return
  }
  if (existing.length === 0 && !p.method) return
  const paidAt = existing[0]?.paidAt ?? p.soldAt
  // A split bill keeps its split unless the owner picks one method for it.
  if (!p.method && existing.length > 1) {
    const refit = refitSplit(existing.map(e => ({ method: e.method, amount: e.amount })), p.total)
    await clearPayments(tx, p.saleId)
    for (const part of refit) {
      await recordPayment(tx, { venueId: p.venueId, saleId: p.saleId, method: part.method, amount: part.amount, userId: p.userId, paidAt })
    }
    return
  }
  await clearPayments(tx, p.saleId)
  await recordPayment(tx, {
    venueId: p.venueId, saleId: p.saleId, amount: p.total, userId: p.userId,
    method: p.method ?? existing[0]?.method ?? 'cash',
    paidAt,
  })
}

/**
 * Correct a counter sale after it was logged: channel, total, note, paid
 * state and its item lines. Stock follows the change: the old lines' usage
 * goes back into stock and the new lines' usage comes out, in one
 * transaction. Online orders change only through Confirm or Reject.
 */
export async function updateSale(saleId: string, raw: EditSaleInput): Promise<{ error?: string }> {
  const { dbUser, venue } = await requireVenue()
  // Changing a past sale changes the day's takings, so it's the owner's call,
  // like deleting one. Staff ring up a new sale instead.
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
  if (!z.string().uuid().safeParse(saleId).success) return { error: 'Sale not found.' }
  const parsed = EditSaleSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the sale and try again.' }
  const input = parsed.data

  if (!input.keepItems && input.items.length > 0) {
    const ids = [...new Set(input.items.map(i => i.dishId))]
    const owned = await db.select({ id: dishes.id }).from(dishes)
      .where(and(eq(dishes.venueId, venue.id), inArray(dishes.id, ids)))
    if (owned.length !== ids.length) return { error: 'One of those dishes was not found. Refresh and try again.' }
  }

  const result = await db.transaction(async tx => {
    const [sale] = await tx.select().from(sales)
      .where(and(eq(sales.id, saleId), eq(sales.venueId, venue.id)))
      .for('update')
    if (!sale) return { error: 'Sale not found. It may have been deleted.' }
    if (sale.isOnline) return { error: 'Online orders change only through Confirm or Reject.' }

    const oldItems = await tx
      .select({ dishId: saleItems.dishId, qty: saleItems.qty, unitCost: saleItems.unitCost })
      .from(saleItems)
      .where(eq(saleItems.saleId, saleId))

    if (!input.keepItems) {
      // Put back what the old lines used, then take out what the new ones use.
      const restore = await ingredientUsage(tx, oldItems)
      const deduct  = await ingredientUsage(tx, input.items)
      for (const [ingredientId, change] of netStockChange(restore, deduct)) {
        await tx.update(ingredients)
          .set({
            stockQty:  sql`GREATEST('0'::numeric, ${ingredients.stockQty}::numeric + ${String(change)}::numeric)`,
            updatedAt: new Date(),
          })
          .where(and(eq(ingredients.id, ingredientId), eq(ingredients.venueId, venue.id)))
      }

      // A dish already on the sale keeps the cost it was sold at; a dish added
      // in the edit is costed from today's recipe.
      const keptCost = new Map<string, number>()
      for (const o of oldItems) if (o.dishId && !keptCost.has(o.dishId)) keptCost.set(o.dishId, o.unitCost)
      const fresh = await recipeCostByDish(tx, input.items.map(i => i.dishId).filter(id => !keptCost.has(id)))

      await tx.delete(saleItems).where(eq(saleItems.saleId, saleId))
      if (input.items.length > 0) {
        await tx.insert(saleItems).values(input.items.map(item => ({
          saleId,
          dishId:    item.dishId,
          qty:       item.qty,
          unitPrice: item.unitPrice,
          unitCost:  keptCost.get(item.dishId) ?? fresh.get(item.dishId) ?? 0,
        })))
      }
    }

    await tx.update(sales).set({
      channel: input.channel,
      total:   input.total,
      note:    input.note.trim() || null,
      isPaid:  input.isPaid ?? sale.isPaid,
    }).where(eq(sales.id, saleId))

    await syncPaymentAfterEdit(tx, {
      venueId: venue.id, saleId, userId: dbUser.id, soldAt: sale.soldAt,
      wasPaid: sale.isPaid, nowPaid: input.isPaid ?? sale.isPaid,
      total: input.total, method: input.paymentMethod,
    })

    await tx.insert(auditLogs).values({
      venueId:   venue.id,
      userId:    dbUser.id,
      action:    'sale.updated',
      tableName: 'sales',
      recordId:  saleId,
      oldData:   { channel: sale.channel, total: sale.total, note: sale.note, isPaid: sale.isPaid, lines: oldItems.length },
      newData:   { channel: input.channel, total: input.total, note: input.note.trim() || null, isPaid: input.isPaid ?? sale.isPaid, lines: input.keepItems ? oldItems.length : input.items.length },
    })
    return {}
  })

  revalidatePath('/sales')
  revalidatePath('/inventory')
  revalidatePath('/dashboard')
  return result
}

export async function getSaleItems(saleId: string) {
  const { venue, dbUser } = await requireVenue()
  if (!z.string().uuid().safeParse(saleId).success) return []
  const rows = await db
    .select({
      id:        saleItems.id,
      dishName:  dishes.name,
      qty:       saleItems.qty,
      unitPrice: saleItems.unitPrice,
      unitCost:  saleItems.unitCost,
    })
    .from(saleItems)
    .leftJoin(dishes, eq(saleItems.dishId, dishes.id))
    .innerJoin(sales, eq(saleItems.saleId, sales.id))
    .where(and(eq(saleItems.saleId, saleId), eq(sales.venueId, venue.id)))
  // Food cost is the owner's to see.
  return canSeeFinancials(dbUser) ? rows : rows.map(r => ({ ...r, unitCost: 0 }))
}

/**
 * Flip a counter sale between paid and unpaid. Online orders are excluded:
 * their paid flag also records whether stock was taken out, so they change
 * only through Confirm or Reject.
 */
export async function toggleSalePaid(saleId: string, method: PaymentMethod = 'cash'): Promise<{ error?: string }> {
  const { venue, dbUser } = await requireVenue()
  if (!z.string().uuid().safeParse(saleId).success) return { error: 'Sale not found.' }
  if (!PAYMENT_METHODS.includes(method)) method = 'cash'
  const updated = await db.transaction(async tx => {
    const rows = await tx.update(sales)
      .set({ isPaid: sql`NOT ${sales.isPaid}` })
      .where(and(eq(sales.id, saleId), eq(sales.venueId, venue.id), eq(sales.isOnline, false)))
      .returning({ id: sales.id, isPaid: sales.isPaid, total: sales.total })
    const row = rows[0]
    if (row?.isPaid) await recordPayment(tx, { venueId: venue.id, saleId, method, amount: row.total, userId: dbUser.id })
    else if (row) await clearPayments(tx, saleId)
    return rows
  })
  revalidatePath('/sales')
  revalidatePath('/dashboard')
  revalidatePath('/close-day')
  if (updated.length === 0) return { error: 'Online orders change only through Confirm or Reject.' }
  return {}
}

/**
 * Mark every currently-unpaid sale in this venue as paid in one round-trip.
 * Pending online orders are left alone: they are settled with Confirm, which
 * also takes the stock out.
 * Used by the "Settle all unpaid" header button on the sales screen and
 * during end-of-day close-out.
 */
export async function settleAllUnpaid(method: PaymentMethod = 'cash') {
  const { venue, dbUser } = await requireVenue()
  if (!PAYMENT_METHODS.includes(method)) method = 'cash'
  const settled = await db.transaction(async tx => {
    const rows = await tx.update(sales)
      .set({ isPaid: true })
      .where(and(eq(sales.venueId, venue.id), eq(sales.isPaid, false), eq(sales.isOnline, false)))
      .returning({ id: sales.id, total: sales.total })
    for (const r of rows) {
      const ok = await recordPayment(tx, { venueId: venue.id, saleId: r.id, method, amount: r.total, userId: dbUser.id })
      if (!ok) break // payments table not there yet; nothing more to record
    }
    return rows.length
  })
  revalidatePath('/sales')
  revalidatePath('/dashboard')
  revalidatePath('/close-day')
  return { settled }
}

export async function deleteSale(saleId: string) {
  const { venue, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }

  await db.transaction(async tx => {
    // Verify sale belongs to this venue
    const [sale] = await tx
      .select({ id: sales.id, isOnline: sales.isOnline, isPaid: sales.isPaid, total: sales.total })
      .from(sales)
      .where(and(eq(sales.id, saleId), eq(sales.venueId, venue.id)))
      .limit(1)
    if (!sale) return

    // The number stays used: its receipt is marked void, not freed.
    await voidReceipt(tx, { venueId: venue.id, saleId, total: sale.total, userId: dbUser.id })

    // A pending online order never took stock out, so there is none to put back.
    const tookStock = !(sale.isOnline && !sale.isPaid)
    if (tookStock) {
      const items = await tx
        .select({ dishId: saleItems.dishId, qty: saleItems.qty })
        .from(saleItems)
        .where(eq(saleItems.saleId, saleId))

      const restorations = await ingredientUsage(tx, items)
      for (const [ingredientId, amount] of restorations) {
        await tx
          .update(ingredients)
          .set({ stockQty: sql`${ingredients.stockQty}::numeric + ${String(amount)}::numeric`, updatedAt: new Date() })
          .where(and(eq(ingredients.id, ingredientId), eq(ingredients.venueId, venue.id)))
      }
    }

    await tx.delete(sales).where(eq(sales.id, saleId))
  })

  revalidatePath('/sales')
  revalidatePath('/inventory')
  revalidatePath('/dashboard')
}
