'use server'

import { db } from '@/lib/db'
import { ingredients, auditLogs, expenses } from '@/lib/db/schema'
import { and, count, eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { requireVenue } from '@/lib/queries/auth'
import { ownerOnlyError } from '@/lib/permissions'
import { deleteIngredientForVenue } from '@/lib/ingredient-delete'
import { isPro, BASIC_INGREDIENT_LIMIT } from '@/lib/plan'
import { z } from 'zod'

const IngredientSchema = z.object({
  name:              z.string().min(1, 'Name is required').max(120),
  unit:              z.string().min(1, 'Unit is required').max(30),
  costPerUnit:       z.number().min(0).finite(),
  lowStockThreshold: z.number().min(0).finite(),
})

const AdjustStockSchema = z.object({
  ingredientId: z.string().uuid(),
  delta:        z.number().finite(),
  movementType: z.enum(['received', 'used', 'wasted', 'adjusted']),
  reason:       z.string().max(255),
})

export async function addIngredient(input: {
  name: string
  unit: string
  costPerUnit: number
  stockQty: number
  lowStockThreshold: number
}) {
  const parsed = IngredientSchema.extend({ stockQty: z.number().min(0).finite() }).safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  const { venue, account, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }

  // Same Basic-plan cap as the Menu page, so it can't be skipped from here.
  if (!isPro(account)) {
    const [{ total }] = await db.select({ total: count() }).from(ingredients).where(eq(ingredients.venueId, venue.id))
    if (total >= BASIC_INGREDIENT_LIMIT) {
      return { error: `Basic plan is limited to ${BASIC_INGREDIENT_LIMIT} ingredients. Upgrade to Pro for unlimited.` }
    }
  }

  await db.insert(ingredients).values({
    venueId:           venue.id,
    name:              input.name.trim(),
    unit:              input.unit,
    costPerUnit:       input.costPerUnit,
    stockQty:          String(input.stockQty),
    lowStockThreshold: String(input.lowStockThreshold),
  })

  revalidatePath('/inventory')
  revalidatePath('/dashboard')
}

export async function updateIngredient(id: string, input: {
  name: string
  unit: string
  costPerUnit: number
  lowStockThreshold: number
}): Promise<{ error?: string }> {
  const parsed = IngredientSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  const { venue, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }

  const [row] = await db.select({ id: ingredients.id })
    .from(ingredients)
    .where(and(eq(ingredients.id, id), eq(ingredients.venueId, venue.id)))
    .limit(1)
  if (!row) return { error: 'Ingredient not found' }

  await db.update(ingredients).set({
    name:              input.name.trim(),
    unit:              input.unit,
    costPerUnit:       input.costPerUnit,
    lowStockThreshold: String(input.lowStockThreshold),
    updatedAt:         new Date(),
  }).where(and(eq(ingredients.id, id), eq(ingredients.venueId, venue.id)))

  revalidatePath('/inventory')
  revalidatePath('/menu')
  return {}
}

export async function deleteIngredient(ingredientId: string): Promise<{ error?: string }> {
  const { venue, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
  const res = await deleteIngredientForVenue(venue.id, ingredientId)
  if (res.error) return res
  revalidatePath('/inventory')
  revalidatePath('/menu')
  return {}
}

const ReceiveSchema = z.object({
  items: z.array(z.object({
    ingredientId: z.string().uuid(),
    qty:          z.number().finite().positive().max(1_000_000),
    totalCost:    z.number().int().min(0).max(1_000_000_000).optional(), // cents paid for this line
  })).min(1, 'Enter at least one quantity.').max(200),
  logExpense: z.boolean().default(false),
  vendor:     z.string().trim().max(120).optional(),
})

/**
 * Receive a delivery. Adds the quantities to stock and, where the owner typed
 * what each line cost, updates that ingredient's cost per unit so dish costing
 * follows the latest price. Optionally logs the whole delivery as one
 * Ingredients expense.
 */
export async function bulkReceiveStock(input: z.input<typeof ReceiveSchema>): Promise<{ error?: string; received?: number }> {
  const parsed = ReceiveSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the quantities and try again.' }
  const { items, logExpense, vendor } = parsed.data
  const { venue, authUser } = await requireVenue()

  let received = 0
  let expenseTotal = 0
  const noteParts: string[] = []

  await db.transaction(async tx => {
    for (const item of items) {
      const [ing] = await tx.select({ stockQty: ingredients.stockQty, name: ingredients.name, unit: ingredients.unit, costPerUnit: ingredients.costPerUnit })
        .from(ingredients)
        .where(and(eq(ingredients.id, item.ingredientId), eq(ingredients.venueId, venue.id)))
        .limit(1)
      if (!ing) continue
      const oldQty = parseFloat(ing.stockQty)
      const newQty = oldQty + item.qty
      const newCost = item.totalCost && item.totalCost > 0 ? Math.round(item.totalCost / item.qty) : null

      await tx.update(ingredients)
        .set({
          stockQty:  String(newQty),
          ...(newCost !== null ? { costPerUnit: newCost } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(ingredients.id, item.ingredientId), eq(ingredients.venueId, venue.id)))

      await tx.insert(auditLogs).values({
        venueId: venue.id, userId: authUser.id,
        action: 'stock.received', tableName: 'ingredients', recordId: item.ingredientId,
        oldData: { stockQty: oldQty, name: ing.name, costPerUnit: ing.costPerUnit },
        newData: {
          stockQty: newQty, delta: item.qty, movementType: 'received',
          reason: vendor ? `Delivery from ${vendor}` : 'Delivery',
          ...(newCost !== null ? { costPerUnit: newCost } : {}),
        },
      })

      received++
      if (item.totalCost && item.totalCost > 0) {
        expenseTotal += item.totalCost
        noteParts.push(`${item.qty} ${ing.unit} ${ing.name}`)
      }
    }

    if (logExpense && expenseTotal > 0) {
      const today = new Date().toLocaleDateString('en-CA', { timeZone: venue.timezone || 'Asia/Manila' })
      await tx.insert(expenses).values({
        venueId:    venue.id,
        userId:     authUser.id,
        expensedAt: today,
        category:   'ingredients',
        amount:     expenseTotal,
        vendor:     vendor || null,
        note:       `Delivery: ${noteParts.join(', ')}`.slice(0, 500),
      })
    }
  })

  if (received === 0) return { error: 'None of those ingredients were found. Refresh and try again.' }

  revalidatePath('/inventory')
  revalidatePath('/menu')
  revalidatePath('/dashboard')
  if (logExpense && expenseTotal > 0) {
    revalidatePath('/expenses')
    revalidatePath('/reports')
  }
  return { received }
}

export async function adjustStock(input: {
  ingredientId: string
  delta: number        // positive = add, negative = remove
  movementType: 'received' | 'used' | 'wasted' | 'adjusted'
  reason: string
}) {
  const parsed = AdjustStockSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  const { venue, authUser } = await requireVenue()

  const [ingredient] = await db
    .select()
    .from(ingredients)
    .where(and(eq(ingredients.id, input.ingredientId), eq(ingredients.venueId, venue.id)))
    .limit(1)

  if (!ingredient) return { error: 'Ingredient not found' }

  const oldQty = parseFloat(ingredient.stockQty)
  const newQty = Math.max(0, oldQty + input.delta)

  await db.transaction(async tx => {
    await tx
      .update(ingredients)
      .set({ stockQty: String(newQty), updatedAt: new Date() })
      .where(and(eq(ingredients.id, input.ingredientId), eq(ingredients.venueId, venue.id)))

    await tx.insert(auditLogs).values({
      venueId:   venue.id,
      userId:    authUser.id,
      action:    'stock.adjusted',
      tableName: 'ingredients',
      recordId:  input.ingredientId,
      oldData:   { stockQty: oldQty, name: ingredient.name },
      newData:   { stockQty: newQty, delta: input.delta, movementType: input.movementType, reason: input.reason },
    })
  })

  revalidatePath('/inventory')
}
