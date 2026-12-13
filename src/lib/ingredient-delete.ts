import { db } from '@/lib/db'
import { ingredients, recipeItems, dishes } from '@/lib/db/schema'
import { and, eq } from 'drizzle-orm'

/**
 * Deletes an ingredient if no recipe uses it. Recipes hold it with
 * ON DELETE RESTRICT, so deleting a used one used to crash the page; now the
 * owner is told which dishes to change first.
 */
export async function deleteIngredientForVenue(venueId: string, ingredientId: string): Promise<{ error?: string }> {
  const usedIn = await db
    .selectDistinct({ name: dishes.name })
    .from(recipeItems)
    .innerJoin(dishes, eq(recipeItems.dishId, dishes.id))
    .where(and(eq(recipeItems.ingredientId, ingredientId), eq(dishes.venueId, venueId)))
    .limit(4)

  if (usedIn.length > 0) {
    const names = usedIn.slice(0, 3).map(d => d.name).join(', ')
    const more = usedIn.length > 3 ? ' and more' : ''
    return { error: `This ingredient is in the recipe for ${names}${more}. Remove it from those recipes first.` }
  }

  await db.delete(ingredients).where(and(eq(ingredients.id, ingredientId), eq(ingredients.venueId, venueId)))
  return {}
}
