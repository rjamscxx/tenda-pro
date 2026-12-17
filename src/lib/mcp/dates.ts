/**
 * Dates the tools take are the venue's own calendar days, YYYY-MM-DD.
 */
export const MAX_RANGE_DAYS = 366

export function isIsoDate(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const t = new Date(`${d}T00:00:00Z`)
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d
}

export function daysBetween(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000)
}

/** An error message for a bad range, or null when it's fine. Both ends count. */
export function rangeError(start: string, end: string, maxDays = MAX_RANGE_DAYS): string | null {
  if (!isIsoDate(start)) return `start_date "${start}" is not a real date in YYYY-MM-DD form.`
  if (!isIsoDate(end)) return `end_date "${end}" is not a real date in YYYY-MM-DD form.`
  const span = daysBetween(start, end)
  if (span < 0) return 'end_date is before start_date.'
  if (span + 1 > maxDays) return `That range is ${span + 1} days. Ask for ${maxDays} days or fewer at a time.`
  return null
}

/** Every day from start to end, both included. */
export function eachDay(start: string, end: string): string[] {
  const out: string[] = []
  const n = daysBetween(start, end)
  for (let i = 0; i <= n; i++) {
    out.push(new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10))
  }
  return out
}

/** Today's date on the venue's clock. */
export function todayIn(tz: string, now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: tz })
}

/** Centavos to pesos, kept to two decimals so Claude doesn't do the division. */
export function pesos(cents: number | string | null | undefined): number {
  return Math.round(Number(cents ?? 0)) / 100
}
