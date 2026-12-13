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
import { issueReceipt, voidReceipt, receiptNumbersFor, getBusinessProfile } from '@/lib/queries/receipts'
import type { BusinessProfile } from '@/lib/receipts'
import { recordPayment, clearPayments, isMissingTable } from '@/lib/queries/payments'
import { salePayments } from '@/lib/db/schema'
import { computeBill, isStatutory, MAX_DINERS, type Bill, type DiscountInput } from '@/lib/discounts'
import { adjustmentOf, adjustmentsReady, dropAdjustment, saveAdjustment } from '@/lib/queries/adjustments'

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
  // How the POS reached the total. When sent, the server works the total out
  // again from the items and saves the breakdown for the receipt.
  bill:          z.object({
    discount: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('none') }),
      z.object({ kind: z.literal('regular'), percent: z.number().min(0).max(100).optional(), amount: z.number().int().min(0).optional() }),
      z.object({ kind: z.enum(['senior', 'pwd']), qualified: z.number().int().min(1).max(MAX_DINERS), diners: z.number().int().min(1).max(MAX_DINERS) }),
    ]),
    servicePercent: z.number().min(0).max(30).optional(),
    holderName:     z.string().trim().max(80).optional(),
    holderIdNumber: z.string().trim().max(40).optional(),
  }).optional(),
})

export interface BillSpec {
  discount: DiscountInput
  servicePercent?: number
  holderName?: string
  holderIdNumber?: string
}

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
  bill?: BillSpec               // the POS's discount and service charge
}

export async function logSale(raw: SaleInput): Promise<{ error?: string; saleId?: string; receiptNo?: number | null }> {
  const { dbUser, venue } = await requireVenue()
  const parsed = SaleSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the sale and try again.' }
  const input = parsed.data
  const paid = input.isPaid ?? true

  // Work the total out again from the items, so the saved total and any
  // senior or PWD discount never rest on the number the page sent.
  let bill: Bill | null = null
  if (input.bill) {
    const spec = input.bill
    if (isStatutory(spec.discount.kind)) {
      if (!spec.holderName || !spec.holderIdNumber) return { error: 'Enter the name and ID number on the senior citizen or PWD ID.' }
      if (!(await adjustmentsReady())) return { error: 'Senior and PWD discounts need a quick database update first. Run npm run db:apply-manual once.' }
    }
    const subtotal = input.items.reduce((t, i) => t + i.qty * i.unitPrice, 0)
    const computed = computeBill({ subtotal, vatRegistered: venue.vatRegistered, discount: spec.discount, servicePercent: spec.servicePercent })
    if ('error' in computed) return { error: computed.error }
    if (computed.total !== input.total) return { error: 'The total changed while you were ringing this up. Check the order and charge again.' }
    if (computed.total <= 0) return { error: 'Enter a valid amount.' }
    bill = computed
  }

  let parts: PaymentPart[] = [{ method: input.paymentMethod ?? 'cash', amount: input.total }]
  if (paid && input.payments && input.payments.length > 0) {
    const split = checkSplit(input.payments, input.total)
    if ('error' in split) return { error: split.error }
    parts = split.parts
  }

  // Only dishes from this venue can be sold here.
  if (input.items.length > 0) {
    const ids = [...new Set(input.items.map(i => i.dishId))]
    const owned = await db.select({ id: dishes.id, price: dishes.price }).from(dishes)
      .where(and(eq(dishes.venueId, venue.id), inArray(dishes.id, ids)))
    if (owned.length !== ids.length) return { error: 'One of those dishes was not found. Refresh and try again.' }
    // The POS rings up menu prices, so a POS sale must match them. (The Sales
    // form lets the owner log a past sale at the price charged then.)
    if (bill) {
      const price = new Map(owned.map(d => [d.id, d.price]))
      if (input.items.some(i => price.get(i.dishId) !== i.unitPrice)) {
        return { error: 'A menu price changed while you were ringing this up. Refresh the POS and charge again.' }
      }
    }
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

    if (bill) {
      const statutory = isStatutory(bill.kind)
      const saved = await saveAdjustment(tx, {
        venueId: venue.id, saleId: saleRow.id, bill,
        holderName: statutory ? input.bill?.holderName : null,
        holderIdNumber: statutory ? input.bill?.holderIdNumber : null,
      })
      // A senior or PWD sale must keep its ID record; the check above makes
      // this unreachable unless the table vanished mid-sale.
      if (!saved && statutory) throw new Error('sale_adjustments missing')
    }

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

    // The discount and VAT on a senior or PWD sale were worked out from its
    // items, so changing the items or the amount would leave them wrong.
    const adj = await adjustmentOf(tx, saleId)
    if (adj && isStatutory(adj.kind as Bill['kind']) && (input.total !== sale.total || !input.keepItems)) {
      return { error: 'This sale has a senior or PWD discount. To change the amount, delete it and ring it up again on the POS.' }
    }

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

    // A plain discount or service charge no longer explains a new total.
    if (adj && !isStatutory(adj.kind as Bill['kind']) && input.total !== sale.total) await dropAdjustment(tx, saleId)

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

export interface ReprintData {
  receiptNo: number | null
  soldAt: string
  channel: string
  note: string | null
  customerName: string | null
  total: number
  items: { key: string; name: string; qty: number; unitPrice: number }[]
  payments: PaymentPart[]
  bill: {
    kind: Bill['kind']; subtotal: number; regularDiscount: number; vatRemoved: number; statutoryDiscount: number
    vatExemptSales: number; serviceCharge: number; qualified: number; diners: number
    holderName: string | null; holderIdNumber: string | null
  } | null
  venueName: string
  vatRegistered: boolean
  profile: BusinessProfile | null
  reprintedAt: string
}

/**
 * Everything needed to print a copy of a past sale's receipt, marked as a
 * reprint. Each reprint is written to the audit log, so the owner can see
 * who printed copies and when.
 */
export async function getReprint(saleId: string): Promise<{ error?: string; data?: ReprintData }> {
  const { venue, dbUser } = await requireVenue()
  if (!z.string().uuid().safeParse(saleId).success) return { error: 'Sale not found.' }
  const [sale] = await db.select().from(sales).where(and(eq(sales.id, saleId), eq(sales.venueId, venue.id))).limit(1)
  if (!sale) return { error: 'Sale not found. It may have been deleted.' }
  if (sale.isOnline && !sale.isPaid) return { error: 'This online order isn’t confirmed yet, so it has no receipt.' }

  const [items, pays, numbers, adj, profile] = await Promise.all([
    db.select({ id: saleItems.id, name: dishes.name, qty: saleItems.qty, unitPrice: saleItems.unitPrice })
      .from(saleItems).leftJoin(dishes, eq(dishes.id, saleItems.dishId)).where(eq(saleItems.saleId, saleId)),
    db.transaction(tx => paymentsOf(tx, saleId)),
    receiptNumbersFor(venue.id, [saleId]),
    db.transaction(tx => adjustmentOf(tx, saleId)),
    getBusinessProfile(venue.id),
  ])

  await db.insert(auditLogs).values({
    venueId: venue.id, userId: dbUser.id, action: 'receipt.reprinted', tableName: 'sales', recordId: saleId,
    oldData: null, newData: { receiptNo: numbers.get(saleId) ?? null },
  })

  return {
    data: {
      receiptNo: numbers.get(saleId) ?? null,
      soldAt: sale.soldAt.toISOString(),
      channel: sale.channel,
      note: sale.note,
      customerName: sale.customerName,
      total: sale.total,
      items: items.map(i => ({ key: i.id, name: i.name ?? 'Removed dish', qty: i.qty, unitPrice: i.unitPrice })),
      payments: sale.isPaid ? pays.map(p => ({ method: p.method, amount: p.amount })) : [],
      bill: adj && {
        kind: adj.kind as Bill['kind'], subtotal: adj.subtotal, regularDiscount: adj.regularDiscount,
        vatRemoved: adj.vatRemoved, statutoryDiscount: adj.statutoryDiscount, vatExemptSales: adj.vatExemptSales,
        serviceCharge: adj.serviceCharge, qualified: adj.qualified, diners: adj.diners,
        holderName: adj.holderName, holderIdNumber: adj.holderIdNumber,
      },
      venueName: venue.name,
      vatRegistered: venue.vatRegistered,
      profile: profile ?? null,
      reprintedAt: new Date().toISOString(),
    },
  }
}
