import { describe, it, expect } from 'vitest'
import { formatReceiptNo, vatBreakdown, receiptTitle, cleanTin } from './receipts'

describe('formatReceiptNo', () => {
  it('pads to eight digits', () => {
    expect(formatReceiptNo(1)).toBe('00000001')
    expect(formatReceiptNo(123456789)).toBe('123456789')
  })
  it('is blank for a sale with no number', () => {
    expect(formatReceiptNo(null)).toBe('')
    expect(formatReceiptNo(0)).toBe('')
  })
})

describe('vatBreakdown', () => {
  it('splits a VAT-inclusive amount', () => {
    expect(vatBreakdown(11200, true)).toEqual({ vatable: 10000, vat: 1200, nonVat: 0 })
  })
  it('keeps the parts adding up to the amount', () => {
    const b = vatBreakdown(9999, true)
    expect(b.vatable + b.vat).toBe(9999)
  })
  it('puts everything under non-VAT when not registered', () => {
    expect(vatBreakdown(5000, false)).toEqual({ vatable: 0, vat: 0, nonVat: 5000 })
  })
})

describe('receiptTitle', () => {
  it('is a plain receipt without a PTU', () => {
    expect(receiptTitle(null)).toEqual({ title: 'Receipt', notInvoice: true })
    expect(receiptTitle({ registeredName: 'X', tin: null, address: null, ptuNumber: '  ', receiptFooter: null }).notInvoice).toBe(true)
  })
  it('is a sales invoice with a PTU', () => {
    expect(receiptTitle({ registeredName: null, tin: null, address: null, ptuNumber: 'FP012345', receiptFooter: null }))
      .toEqual({ title: 'Sales Invoice', notInvoice: false })
  })
})

describe('cleanTin', () => {
  it('keeps digits and dashes', () => {
    expect(cleanTin(' 123-456-789-00000 ')).toBe('123-456-789-00000')
    expect(cleanTin('12a3=4')).toBe('1234')
  })
})
