import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/db', () => ({ db: {} }))
import { bookTotals, type DiscountBookRow } from './discountBook'

const row = (kind: 'senior' | 'pwd', gross: number, discount: number, vatRemoved = 0, exempt = 0): DiscountBookRow => ({
  saleId: 'x', soldAt: new Date(), receiptNo: 1, kind, holderName: 'A', holderIdNumber: '1', qualified: 1, diners: 1,
  gross, vatExemptSales: exempt, vatRemoved, discount, net: gross - discount - vatRemoved,
})

describe('bookTotals', () => {
  it('adds up senior and PWD sales separately and together', () => {
    const t = bookTotals([row('senior', 14000, 1250, 750, 6250), row('senior', 14000, 1400), row('pwd', 10000, 2000)])
    expect(t.senior).toEqual({ count: 2, gross: 28000, vatExemptSales: 6250, vatRemoved: 750, discount: 2650, net: 24600 })
    expect(t.pwd).toEqual({ count: 1, gross: 10000, vatExemptSales: 0, vatRemoved: 0, discount: 2000, net: 8000 })
    expect(t.all.count).toBe(3)
    expect(t.all.net).toBe(32600)
  })

  it('is all zeros for an empty month', () => {
    expect(bookTotals([]).all).toEqual({ count: 0, gross: 0, vatExemptSales: 0, vatRemoved: 0, discount: 0, net: 0 })
  })
})
