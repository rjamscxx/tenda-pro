import { db } from '@/lib/db'
import {
  venues, suppliers, ingredients, dishes, recipeItems, sales, saleItems,
  employees, shifts, payrollRuns, payrollItems, expenses, wasteLogs,
  checklistTemplates, checklistItems, checklistRuns, checklistRunItems,
  salePayments, dayCloses, saleReceipts, receiptCounters, businessProfiles, saleAdjustments,
} from '@/lib/db/schema'
import { isMissingTable } from '@/lib/queries/payments'
import { eq } from 'drizzle-orm'
import { buildDemoBusiness, type BuildOptions } from './business'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

// Postgres caps one statement at 65,535 parameters; 400 rows stays well under.
const BATCH = 400

async function insertAll<T>(rows: T[], insert: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += BATCH) await insert(rows.slice(i, i + BATCH))
}

/**
 * Payment methods and drawer counts live in tables that come from a database
 * update. Before it's run, the sample still loads, just without them.
 */
async function insertIfReady(tx: Tx, fill: (sp: Tx) => Promise<void>): Promise<boolean> {
  try {
    await tx.transaction(async sp => { await fill(sp as Tx) })
    return true
  } catch (e) {
    if (isMissingTable(e)) return false
    throw e
  }
}

/**
 * Fills a venue with the sample carinderia (menu, stock, suppliers, sales,
 * expenses, staff, shifts, payroll, waste and checklists). Runs inside the
 * caller's transaction so a failure leaves nothing half-made.
 *
 * starter keeps it light for a real owner's new venue: menu, stock,
 * suppliers, sales and checklist templates only, with no staff, payroll,
 * expenses, waste or past checklist runs to clean up later.
 *
 * withVenueSettings also sets the revenue goal, expense budget and food-cost
 * target. Use it only for a venue made just for the sample, never for a
 * real owner's venue.
 */
export async function seedDemoBusiness(
  tx: Tx,
  opts: Omit<BuildOptions, 'now'> & { now?: Date; withVenueSettings?: boolean; starter?: boolean },
) {
  const data = buildDemoBusiness({ ...opts, now: opts.now ?? new Date() })

  if (opts.withVenueSettings) {
    await tx.update(venues).set({ ...data.venueSettings, updatedAt: new Date() }).where(eq(venues.id, opts.venueId))
  }

  await insertAll(data.suppliers,          c => tx.insert(suppliers).values(c))
  await insertAll(data.ingredients,        c => tx.insert(ingredients).values(c))
  await insertAll(data.dishes,             c => tx.insert(dishes).values(c))
  await insertAll(data.recipeItems,        c => tx.insert(recipeItems).values(c))
  await insertAll(data.sales,              c => tx.insert(sales).values(c))
  await insertAll(data.saleItems,          c => tx.insert(saleItems).values(c))
  await insertIfReady(tx, async sp => {
    await insertAll(data.salePayments, c => sp.insert(salePayments).values(c))
    if (!opts.starter) await insertAll(data.dayCloses, c => sp.insert(dayCloses).values(c))
  })
  // The senior and PWD discounts on a few tables. Their totals already
  // include the discount, so without this table they read as plain sales.
  await insertIfReady(tx, async sp => {
    await insertAll(data.saleAdjustments, c => sp.insert(saleAdjustments).values(c))
  })
  // Receipt numbers only for the venue made just for the sample. A real
  // owner's numbering starts with their own first sale, not sample ones.
  if (opts.withVenueSettings) await insertIfReady(tx, async sp => {
    // Carry on after any numbers the venue already issued, so none repeat.
    const [existing] = await sp.select({ last: receiptCounters.lastNumber }).from(receiptCounters)
      .where(eq(receiptCounters.venueId, opts.venueId)).for('update')
    const offset = existing?.last ?? 0
    await insertAll(data.saleReceipts.map(r => ({ ...r, number: r.number + offset })), c => sp.insert(saleReceipts).values(c))
    const lastNumber = offset + data.receiptCounter.lastNumber
    await sp.insert(receiptCounters).values({ ...data.receiptCounter, lastNumber })
      .onConflictDoUpdate({ target: receiptCounters.venueId, set: { lastNumber, updatedAt: data.receiptCounter.updatedAt } })
    await sp.insert(businessProfiles).values(data.businessProfile).onConflictDoNothing()
  })
  if (opts.starter) {
    await insertAll(data.checklistTemplates, c => tx.insert(checklistTemplates).values(c))
    await insertAll(data.checklistItems,     c => tx.insert(checklistItems).values(c))
    return { dishes: data.dishes.length, ingredients: data.ingredients.length, sales: data.sales.length, expenses: 0, employees: 0, shifts: 0 }
  }

  await insertAll(data.employees,          c => tx.insert(employees).values(c))
  await insertAll(data.shifts,             c => tx.insert(shifts).values(c))
  await insertAll(data.payrollRuns,        c => tx.insert(payrollRuns).values(c))
  await insertAll(data.payrollItems,       c => tx.insert(payrollItems).values(c))
  await insertAll(data.expenses,           c => tx.insert(expenses).values(c))
  await insertAll(data.wasteLogs,          c => tx.insert(wasteLogs).values(c))
  await insertAll(data.checklistTemplates, c => tx.insert(checklistTemplates).values(c))
  await insertAll(data.checklistItems,     c => tx.insert(checklistItems).values(c))
  await insertAll(data.checklistRuns,      c => tx.insert(checklistRuns).values(c))
  await insertAll(data.checklistRunItems,  c => tx.insert(checklistRunItems).values(c))

  return {
    dishes: data.dishes.length,
    ingredients: data.ingredients.length,
    sales: data.sales.length,
    expenses: data.expenses.length,
    employees: data.employees.length,
    shifts: data.shifts.length,
  }
}
