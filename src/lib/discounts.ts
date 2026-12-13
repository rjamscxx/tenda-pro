/**
 * How a bill's total is worked out from its items, with the discount and
 * service charge the cashier picked. The server runs the same sums, so the
 * total saved is never just the number a page sent.
 *
 * Senior citizen and PWD discount (RA 9994 and RA 10754): 20% off the
 * qualified diner's share, and for a VAT-registered business that share is
 * also VAT-exempt, so the 12% VAT comes off first and the 20% is taken from
 * the price without VAT. In a group, only the qualified diners' share gets it:
 * with 1 senior among 4 diners, a quarter of the bill. It can't be combined
 * with another discount.
 */

export const STATUTORY_KINDS = ['senior', 'pwd'] as const
export type StatutoryKind = (typeof STATUTORY_KINDS)[number]
export type DiscountKind = 'none' | 'regular' | StatutoryKind

export const DISCOUNT_LABEL: Record<DiscountKind, string> = {
  none: 'No discount',
  regular: 'Discount',
  senior: 'Senior citizen',
  pwd: 'PWD',
}

export const MAX_DINERS = 50

export type DiscountInput =
  | { kind: 'none' }
  | { kind: 'regular'; percent?: number; amount?: number }
  | { kind: StatutoryKind; qualified: number; diners: number }

export interface Bill {
  kind: DiscountKind
  subtotal: number
  /** A plain discount (percent or peso amount). */
  regularDiscount: number
  /** The VAT taken off the qualified share (VAT-registered only). */
  vatRemoved: number
  /** The 20% senior citizen or PWD discount. */
  statutoryDiscount: number
  /** The qualified share without VAT, before the 20% (VAT-registered only). */
  vatExemptSales: number
  serviceCharge: number
  total: number
  qualified: number
  diners: number
}

export function isStatutory(kind: DiscountKind): kind is StatutoryKind {
  return kind === 'senior' || kind === 'pwd'
}

/** Returns the bill, or an error for a discount that can't apply. */
export function computeBill(p: {
  subtotal: number
  vatRegistered: boolean
  discount: DiscountInput
  servicePercent?: number
}): Bill | { error: string } {
  const subtotal = Math.max(0, Math.round(p.subtotal))
  const servicePct = p.servicePercent ?? 0
  if (!Number.isFinite(servicePct) || servicePct < 0 || servicePct > 30) return { error: 'Service charge must be between 0% and 30%.' }
  const serviceCharge = Math.round(subtotal * servicePct / 100)
  const base: Bill = {
    kind: 'none', subtotal, regularDiscount: 0, vatRemoved: 0, statutoryDiscount: 0,
    vatExemptSales: 0, serviceCharge, total: 0, qualified: 0, diners: 0,
  }
  const d = p.discount

  if (d.kind === 'regular') {
    let off = 0
    if (d.percent != null) {
      if (!Number.isFinite(d.percent) || d.percent < 0 || d.percent > 100) return { error: 'A discount must be between 0% and 100%.' }
      off = Math.round(subtotal * d.percent / 100)
    } else if (d.amount != null) {
      if (!Number.isInteger(d.amount) || d.amount < 0) return { error: 'Enter a valid discount amount.' }
      if (d.amount > subtotal) return { error: 'The discount is more than the bill.' }
      off = d.amount
    }
    const bill = { ...base, kind: off > 0 ? 'regular' as const : 'none' as const, regularDiscount: off }
    return { ...bill, total: Math.max(0, subtotal - off + serviceCharge) }
  }

  if (d.kind === 'senior' || d.kind === 'pwd') {
    const { qualified, diners } = d
    if (!Number.isInteger(diners) || diners < 1 || diners > MAX_DINERS) return { error: `Diners must be between 1 and ${MAX_DINERS}.` }
    if (!Number.isInteger(qualified) || qualified < 1 || qualified > diners) return { error: 'The qualified diners must be at least 1 and no more than all diners.' }
    const share = Math.round(subtotal * qualified / diners)
    const shareNet = p.vatRegistered ? Math.round(share / 1.12) : share
    const statutory = Math.round(shareNet * 0.2)
    const vatRemoved = share - shareNet
    return {
      ...base, kind: d.kind, qualified, diners,
      vatRemoved, statutoryDiscount: statutory,
      vatExemptSales: p.vatRegistered ? shareNet : 0,
      total: Math.max(0, subtotal - vatRemoved - statutory + serviceCharge),
    }
  }

  return { ...base, total: subtotal + serviceCharge }
}

/** Every peso taken off the bill: the discount, plus VAT taken off a senior or PWD share. */
export function totalOff(b: Pick<Bill, 'regularDiscount' | 'vatRemoved' | 'statutoryDiscount'>): number {
  return b.regularDiscount + b.vatRemoved + b.statutoryDiscount
}

/**
 * The VAT lines for a receipt or a day: the VATable part of the total, the
 * 12% VAT in it, and the VAT-exempt sales of senior and PWD shares.
 */
export function billVat(total: number, vatExemptSales: number, statutoryDiscount: number, vatRegistered: boolean) {
  if (!vatRegistered) return { vatable: 0, vat: 0, exempt: 0, nonVat: total }
  const vatableGross = Math.max(0, total - Math.max(0, vatExemptSales - statutoryDiscount))
  const vatable = Math.round(vatableGross / 1.12)
  return { vatable, vat: vatableGross - vatable, exempt: vatExemptSales, nonVat: 0 }
}

/** Shows only the last four characters of an ID number. */
export function maskId(id: string | null | undefined): string {
  const s = (id ?? '').trim()
  if (!s) return ''
  return s.length <= 4 ? s : `••${s.slice(-4)}`
}
