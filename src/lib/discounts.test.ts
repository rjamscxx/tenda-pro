import { describe, it, expect } from 'vitest'
import { computeBill, billVat, maskId, totalOff, type Bill } from './discounts'

const ok = (r: ReturnType<typeof computeBill>): Bill => {
  if ('error' in r) throw new Error(r.error)
  return r
}

describe('computeBill', () => {
  it('adds a service charge with no discount', () => {
    const b = ok(computeBill({ subtotal: 50000, vatRegistered: false, discount: { kind: 'none' }, servicePercent: 10 }))
    expect(b).toMatchObject({ kind: 'none', serviceCharge: 5000, total: 55000 })
  })

  it('takes a percent or peso discount', () => {
    expect(ok(computeBill({ subtotal: 50000, vatRegistered: false, discount: { kind: 'regular', percent: 10 } })).total).toBe(45000)
    expect(ok(computeBill({ subtotal: 50000, vatRegistered: false, discount: { kind: 'regular', amount: 7500 } })).total).toBe(42500)
    expect('error' in computeBill({ subtotal: 5000, vatRegistered: false, discount: { kind: 'regular', amount: 7500 } })).toBe(true)
  })

  it('treats a zero discount as none', () => {
    expect(ok(computeBill({ subtotal: 1000, vatRegistered: false, discount: { kind: 'regular', percent: 0 } })).kind).toBe('none')
  })

  it('senior alone at a VAT-registered place: VAT off, then 20%', () => {
    // ₱560 bill: ₱500 without VAT, 20% of that is ₱100, so the senior pays ₱400.
    const b = ok(computeBill({ subtotal: 56000, vatRegistered: true, discount: { kind: 'senior', qualified: 1, diners: 1 } }))
    expect(b).toMatchObject({ vatRemoved: 6000, statutoryDiscount: 10000, vatExemptSales: 50000, total: 40000 })
  })

  it('senior alone at a non-VAT place: 20% of the price', () => {
    const b = ok(computeBill({ subtotal: 56000, vatRegistered: false, discount: { kind: 'senior', qualified: 1, diners: 1 } }))
    expect(b).toMatchObject({ vatRemoved: 0, statutoryDiscount: 11200, vatExemptSales: 0, total: 44800 })
  })

  it('PWD in a group of 4 gets the discount on a quarter of the bill', () => {
    // ₱2,240 for 4: the PWD share is ₱560, which becomes ₱400; the rest stays ₱1,680.
    const b = ok(computeBill({ subtotal: 224000, vatRegistered: true, discount: { kind: 'pwd', qualified: 1, diners: 4 } }))
    expect(b.total).toBe(168000 + 40000)
    expect(totalOff(b)).toBe(16000)
  })

  it('rejects impossible diner counts', () => {
    expect('error' in computeBill({ subtotal: 1000, vatRegistered: true, discount: { kind: 'senior', qualified: 3, diners: 2 } })).toBe(true)
    expect('error' in computeBill({ subtotal: 1000, vatRegistered: true, discount: { kind: 'senior', qualified: 0, diners: 2 } })).toBe(true)
    expect('error' in computeBill({ subtotal: 1000, vatRegistered: true, discount: { kind: 'senior', qualified: 1, diners: 1.5 } })).toBe(true)
  })

  it('rejects a silly service charge', () => {
    expect('error' in computeBill({ subtotal: 1000, vatRegistered: false, discount: { kind: 'none' }, servicePercent: 90 })).toBe(true)
  })
})

describe('billVat', () => {
  it('splits a plain VAT bill', () => {
    expect(billVat(11200, 0, 0, true)).toEqual({ vatable: 10000, vat: 1200, exempt: 0, nonVat: 0 })
  })

  it('keeps the senior share out of VAT and adds back up to the total', () => {
    const b = ok(computeBill({ subtotal: 224000, vatRegistered: true, discount: { kind: 'senior', qualified: 1, diners: 4 } }))
    const v = billVat(b.total, b.vatExemptSales, b.statutoryDiscount, true)
    expect(v.exempt).toBe(50000)
    expect(v.vatable + v.vat + v.exempt - b.statutoryDiscount).toBe(b.total)
    expect(v.vatable).toBe(150000)
  })

  it('is all non-VAT for a non-VAT business', () => {
    expect(billVat(5000, 0, 0, false)).toEqual({ vatable: 0, vat: 0, exempt: 0, nonVat: 5000 })
  })
})

describe('maskId', () => {
  it('shows the last four only', () => {
    expect(maskId('QC-2019-004512')).toBe('••4512')
    expect(maskId('123')).toBe('123')
    expect(maskId(null)).toBe('')
  })
})
