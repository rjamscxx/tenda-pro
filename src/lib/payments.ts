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
