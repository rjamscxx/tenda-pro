import { PAYMENT_METHODS, type PaymentMethod } from '@/lib/db/schema'

export { PAYMENT_METHODS, type PaymentMethod }

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  cash:  'Cash',
  gcash: 'GCash',
  maya:  'Maya',
  card:  'Card',
  other: 'Other',
}

export function isPaymentMethod(v: unknown): v is PaymentMethod {
  return typeof v === 'string' && (PAYMENT_METHODS as readonly string[]).includes(v)
}

export type PaymentTotals = Record<PaymentMethod, number>

export function emptyTotals(): PaymentTotals {
  return { cash: 0, gcash: 0, maya: 0, card: 0, other: 0 }
}

/** Adds up payment rows by method. Unknown methods count as Other. */
export function sumByMethod(rows: { method: string; amount: number }[]): PaymentTotals {
  const t = emptyTotals()
  for (const r of rows) t[isPaymentMethod(r.method) ? r.method : 'other'] += r.amount
  return t
}

export interface DrawerInput {
  openingFloat: number // cents in the drawer at opening
  cashSales:    number // cents of cash payments taken today
  cashOut:      number // cents paid out of the drawer (change fund, petty cash)
  counted:      number // cents counted at close
}

/**
 * The cash drawer check. Expected is what should be in the drawer; the
 * difference is counted minus expected, so positive is over and negative is
 * short. Within ₱1 either way counts as balanced, for loose coins.
 */
export function drawerCheck({ openingFloat, cashSales, cashOut, counted }: DrawerInput) {
  const expected = openingFloat + cashSales - cashOut
  const difference = counted - expected
  const status: 'balanced' | 'over' | 'short' =
    Math.abs(difference) <= 100 ? 'balanced' : difference > 0 ? 'over' : 'short'
  return { expected, difference, status }
}

export interface PaymentPart { method: PaymentMethod; amount: number }

/** At most this many methods on one bill. */
export const MAX_SPLIT = 4

/**
 * Checks a bill paid with more than one method: every part is a known method
 * with a positive amount, and the parts add up to the bill exactly. Parts with
 * the same method are merged. Returns the parts to save, or an error to show.
 */
export function checkSplit(parts: { method: string; amount: number }[], total: number): { parts: PaymentPart[] } | { error: string } {
  if (parts.length === 0) return { error: 'Add how the bill was paid.' }
  if (parts.length > MAX_SPLIT) return { error: `Split a bill ${MAX_SPLIT} ways at most.` }
  const merged = new Map<PaymentMethod, number>()
  for (const p of parts) {
    if (!isPaymentMethod(p.method)) return { error: 'Pick how each part was paid.' }
    if (!Number.isInteger(p.amount) || p.amount <= 0) return { error: 'Each part needs an amount above zero.' }
    merged.set(p.method, (merged.get(p.method) ?? 0) + p.amount)
  }
  const sum = [...merged.values()].reduce((a, b) => a + b, 0)
  if (sum !== total) return { error: sum < total ? 'The parts add up to less than the bill.' : 'The parts add up to more than the bill.' }
  return { parts: [...merged].map(([method, amount]) => ({ method, amount })) }
}

/**
 * When a paid bill's total is edited, keeps a split as it was and puts the
 * difference on the last part. If that would take the last part to zero or
 * below, the whole bill goes on the first method instead.
 */
export function refitSplit(parts: PaymentPart[], newTotal: number): PaymentPart[] {
  if (parts.length === 0) return []
  const oldTotal = parts.reduce((a, p) => a + p.amount, 0)
  if (oldTotal === newTotal) return parts
  const last = parts[parts.length - 1]
  const lastAmount = last.amount + (newTotal - oldTotal)
  if (parts.length === 1 || lastAmount <= 0) return [{ method: parts[0].method, amount: newTotal }]
  return [...parts.slice(0, -1), { method: last.method, amount: lastAmount }]
}
