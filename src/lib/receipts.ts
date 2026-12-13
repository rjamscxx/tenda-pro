/** Receipt numbers print as eight digits, like 00000123. */
export function formatReceiptNo(n: number | null | undefined): string {
  if (n == null || !Number.isInteger(n) || n < 1) return ''
  return String(n).padStart(8, '0')
}

/**
 * Splits a VAT-inclusive amount into its VATable part and the 12% VAT in it.
 * For a business that isn't VAT registered, the whole amount is non-VAT sales.
 */
export function vatBreakdown(amount: number, vatRegistered: boolean) {
  if (!vatRegistered) return { vatable: 0, vat: 0, nonVat: amount }
  const vatable = Math.round(amount / 1.12)
  return { vatable, vat: amount - vatable, nonVat: 0 }
}

export interface BusinessProfile {
  registeredName: string | null
  tin: string | null
  address: string | null
  ptuNumber: string | null
  receiptFooter: string | null
}

/**
 * What the printed receipt is called. Only a system the BIR has issued a
 * Permit to Use (PTU) for may print sales invoices, so without one it is a
 * plain receipt that says it isn't an invoice.
 */
export function receiptTitle(profile: BusinessProfile | null): { title: string; notInvoice: boolean } {
  return profile?.ptuNumber?.trim()
    ? { title: 'Sales Invoice', notInvoice: false }
    : { title: 'Receipt', notInvoice: true }
}

/** TINs are written 000-000-000-00000; keep digits and dashes only. */
export function cleanTin(raw: string): string {
  return raw.replace(/[^\d-]/g, '').slice(0, 20)
}
