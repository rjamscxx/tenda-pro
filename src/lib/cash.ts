// Cash helpers for the POS. Amounts are in centavos, like the rest of the app.

const BILLS = [2000, 5000, 10000, 20000, 50000, 100000] // ₱20 to ₱1,000

/**
 * Amounts a customer is likely to hand over for a total: the exact amount,
 * then the next round ₱50 and ₱100, then the next bills of ₱200, ₱500 and
 * ₱1,000. At most five, smallest first, none below the total.
 */
export function quickCashAmounts(total: number): number[] {
  if (!Number.isFinite(total) || total <= 0) return []
  const roundUp = (step: number) => Math.ceil(total / step) * step
  const picks = new Set<number>([total, roundUp(5000), roundUp(10000)])
  for (const bill of BILLS) if (bill >= total) picks.add(bill)
  return [...picks].filter(a => a >= total).sort((a, b) => a - b).slice(0, 5)
}

/** Change to give back, or null when the cash doesn't cover the total. */
export function changeDue(total: number, received: number): number | null {
  if (!Number.isFinite(received) || received < total) return null
  return received - total
}

/** Pesos typed by the cashier (e.g. "500" or "1,000.50") to centavos; NaN if not a number. */
export function pesosToCents(input: string): number {
  const cleaned = input.replace(/[₱,\s]/g, '')
  if (cleaned === '') return NaN
  const n = Number(cleaned)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN
}
