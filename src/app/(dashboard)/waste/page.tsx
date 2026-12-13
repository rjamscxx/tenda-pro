import { db } from '@/lib/db'
import { wasteLogs, ingredients } from '@/lib/db/schema'
import { eq, desc } from 'drizzle-orm'
import { requireVenue } from '@/lib/queries/auth'
import { canSeeFinancials } from '@/lib/permissions'
import { isPro } from '@/lib/plan'
import { canStartTrial } from '@/lib/queries/trial'
import ProLockPage from '@/components/ui/ProLockPage'
import WasteClient from './WasteClient'

export const revalidate = 30
export const metadata = { title: 'Waste Log — Tenda Pro' }

export default async function WastePage() {
  const { venue, account, dbUser } = await requireVenue()
  // Peso losses and ingredient prices only reach the owner's browser.
  const showFin = canSeeFinancials(dbUser)

  if (!isPro(account)) {
    return <ProLockPage feature="Waste Log" hasUsedTrial={!(await canStartTrial(account))} />
  }

  const [rows, ingredientRows] = await Promise.all([
    db
      .select()
      .from(wasteLogs)
      .where(eq(wasteLogs.venueId, venue.id))
      .orderBy(desc(wasteLogs.wastedAt), desc(wasteLogs.createdAt)),
    db
      .select({
        id:          ingredients.id,
        name:        ingredients.name,
        unit:        ingredients.unit,
        costPerUnit: ingredients.costPerUnit,
      })
      .from(ingredients)
      .where(eq(ingredients.venueId, venue.id))
      .orderBy(ingredients.name),
  ])

  const data = rows.map(w => ({
    id:             w.id,
    ingredientName: w.ingredientName,
    qty:            w.qty,
    unit:           w.unit,
    reason:         w.reason,
    estimatedCost:  showFin ? w.estimatedCost : 0,
    note:           w.note,
    wastedAt:       w.wastedAt,
  }))

  const ingredientOptions = ingredientRows.map(i => ({
    id:          i.id,
    name:        i.name,
    unit:        i.unit,
    costPerUnit: showFin ? i.costPerUnit : 0,
  }))

  return (
    <div className="flex flex-col h-full">
      <WasteClient wasteLogs={data} ingredients={ingredientOptions} />
    </div>
  )
}
