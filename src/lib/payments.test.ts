import { describe, it, expect } from 'vitest'
import { drawerCheck, sumByMethod, isPaymentMethod, emptyTotals } from './payments'

describe('sumByMethod', () => {
  it('adds amounts per method and puts unknown methods under other', () => {
    const t = sumByMethod([
      { method: 'cash', amount: 100 }, { method: 'gcash', amount: 250 },
      { method: 'cash', amount: 50 }, { method: 'bitcoin', amount: 7 },
    ])
    expect(t).toEqual({ ...emptyTotals(), cash: 150, gcash: 250, other: 7 })
  })
})

describe('isPaymentMethod', () => {
  it('accepts only the known methods', () => {
    expect(isPaymentMethod('maya')).toBe(true)
    expect(isPaymentMethod('Maya')).toBe(false)
    expect(isPaymentMethod(undefined)).toBe(false)
  })
})

describe('drawerCheck', () => {
  it('expects float plus cash sales minus cash paid out', () => {
    const r = drawerCheck({ openingFloat: 100_000, cashSales: 500_000, cashOut: 20_000, counted: 580_000 })
    expect(r).toEqual({ expected: 580_000, difference: 0, status: 'balanced' })
  })
  it('flags short and over beyond one peso', () => {
    expect(drawerCheck({ openingFloat: 0, cashSales: 10_000, cashOut: 0, counted: 9_000 }).status).toBe('short')
    expect(drawerCheck({ openingFloat: 0, cashSales: 10_000, cashOut: 0, counted: 10_500 }).status).toBe('over')
  })
  it('treats a peso either way as balanced', () => {
    expect(drawerCheck({ openingFloat: 0, cashSales: 10_000, cashOut: 0, counted: 9_900 }).status).toBe('balanced')
    expect(drawerCheck({ openingFloat: 0, cashSales: 10_000, cashOut: 0, counted: 10_100 }).status).toBe('balanced')
  })
})
