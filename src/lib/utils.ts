export function formatCurrency(cents: number, currency = 'PHP'): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(cents / 100)
}

/** Always shows centavos, as a receipt or Z-reading should: ₱1,234.50. */
export function formatCurrencyExact(cents: number, currency = 'PHP'): string {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(cents / 100)
}

/** Whole pesos when the amount is whole, centavos when it isn't: ₱120 or ₱119.50. */
export function formatMoney(cents: number, currency = 'PHP'): string {
  return cents % 100 === 0 ? formatCurrency(cents, currency) : formatCurrencyExact(cents, currency)
}

export function parseCents(value: string): number {
  const num = parseFloat(value.replace(/,/g, ''))
  return Math.round(isNaN(num) ? 0 : num * 100)
}

export function formatDate(date: Date | string): string {
  return new Intl.DateTimeFormat('en-PH', {
    year: 'numeric', month: 'short', day: 'numeric',
  }).format(new Date(date))
}

export function todayISO(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
}

export function cn(...classes: (string | undefined | false | null)[]): string {
  return classes.filter(Boolean).join(' ')
}
