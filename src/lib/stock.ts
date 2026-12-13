import { db } from '@/lib/db'
import { recipeItems } from '@/lib/db/schema'
import { inArray } from 'drizzle-orm'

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
