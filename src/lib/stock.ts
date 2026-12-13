import { db } from '@/lib/db'
import { recipeItems, ingredients } from '@/lib/db/schema'
import { eq, inArray } from 'drizzle-orm'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Adds up the quantity sold per dish, so the same dish on two lines counts twice. */
export function qtyByDish(items: { dishId: string | null; qty: number }[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const i of items) {
    if (!i.dishId) continue
    out.set(i.dishId, (out.get(i.dishId) ?? 0) + i.qty)
  }
  return out
}

/** How much of each ingredient the given lines use up, from the dishes' recipes. */
export async function ingredientUsage(
  tx: Tx,
  items: { dishId: string | null; qty: number }[],
): Promise<Map<string, number>> {
  const perDish = qtyByDish(items)
  const usage = new Map<string, number>()
  if (perDish.size === 0) return usage

  const recipes = await tx
    .select({ dishId: recipeItems.dishId, ingredientId: recipeItems.ingredientId, qty: recipeItems.qty })
    .from(recipeItems)
    .where(inArray(recipeItems.dishId, [...perDish.keys()]))

  for (const r of recipes) {
    const sold = perDish.get(r.dishId) ?? 0
    if (!sold) continue
    usage.set(r.ingredientId, (usage.get(r.ingredientId) ?? 0) + Number(r.qty) * sold)
  }
  return usage
}

/**
 * How each ingredient's stock should move when a sale's lines change: what
 * the old lines used goes back, what the new lines use comes out. Positive
 * means stock goes up. Ingredients with no net change are left out.
 */
export function netStockChange(
  restore: Map<string, number>,
  deduct: Map<string, number>,
): Map<string, number> {
  const net = new Map<string, number>()
  for (const [id, amt] of restore) net.set(id, (net.get(id) ?? 0) + amt)
  for (const [id, amt] of deduct)  net.set(id, (net.get(id) ?? 0) - amt)
  for (const [id, change] of net) if (Math.abs(change) < 1e-9) net.delete(id)
  return net
}

/** Adds up recipe rows into a food cost per dish, in cents, rounded per dish. */
export function sumRecipeCost(rows: { dishId: string; qty: string | number; costPerUnit: number }[]): Map<string, number> {
  const raw = new Map<string, number>()
  for (const r of rows) raw.set(r.dishId, (raw.get(r.dishId) ?? 0) + Number(r.qty) * r.costPerUnit)
  return new Map([...raw].map(([id, c]) => [id, Math.max(0, Math.round(c))]))
}

/**
 * Food cost per dish from today's recipes and ingredient prices, read from the
 * database. Sales store this as each line's cost, so the number can't be set
 * from the browser.
 */
export async function recipeCostByDish(tx: Tx, dishIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(dishIds)]
  if (ids.length === 0) return new Map()
  const rows = await tx
    .select({ dishId: recipeItems.dishId, qty: recipeItems.qty, costPerUnit: ingredients.costPerUnit })
    .from(recipeItems)
    .innerJoin(ingredients, eq(recipeItems.ingredientId, ingredients.id))
    .where(inArray(recipeItems.dishId, ids))
  return sumRecipeCost(rows)
}
