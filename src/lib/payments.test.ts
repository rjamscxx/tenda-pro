import { describe, it, expect } from 'vitest'
import { drawerCheck, sumByMethod, isPaymentMethod, emptyTotals, checkSplit, refitSplit } from './payments'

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

describe('checkSplit', () => {
  it('accepts parts that add up to the bill and merges same methods', () => {
    expect(checkSplit([{ method: 'cash', amount: 300 }, { method: 'gcash', amount: 700 }], 1000))
      .toEqual({ parts: [{ method: 'cash', amount: 300 }, { method: 'gcash', amount: 700 }] })
    expect(checkSplit([{ method: 'cash', amount: 300 }, { method: 'cash', amount: 700 }], 1000))
      .toEqual({ parts: [{ method: 'cash', amount: 1000 }] })
  })
  it('rejects parts that do not add up', () => {
    expect(checkSplit([{ method: 'cash', amount: 300 }, { method: 'gcash', amount: 600 }], 1000)).toHaveProperty('error')
    expect(checkSplit([{ method: 'cash', amount: 500 }, { method: 'gcash', amount: 600 }], 1000)).toHaveProperty('error')
  })
  it('rejects zero, negative, fractional and unknown parts', () => {
    expect(checkSplit([{ method: 'cash', amount: 0 }, { method: 'gcash', amount: 1000 }], 1000)).toHaveProperty('error')
    expect(checkSplit([{ method: 'cash', amount: -100 }, { method: 'gcash', amount: 1100 }], 1000)).toHaveProperty('error')
    expect(checkSplit([{ method: 'cash', amount: 0.5 }, { method: 'gcash', amount: 999.5 }], 1000)).toHaveProperty('error')
    expect(checkSplit([{ method: 'bitcoin', amount: 1000 }], 1000)).toHaveProperty('error')
  })
  it('rejects more than four parts and none at all', () => {
    expect(checkSplit([], 1000)).toHaveProperty('error')
    expect(checkSplit(Array.from({ length: 5 }, () => ({ method: 'cash', amount: 200 })), 1000)).toHaveProperty('error')
  })
})

describe('refitSplit', () => {
  const split = [{ method: 'cash' as const, amount: 300 }, { method: 'gcash' as const, amount: 700 }]
  it('keeps the split when the total is the same', () => {
    expect(refitSplit(split, 1000)).toEqual(split)
  })
  it('puts a change in total on the last part', () => {
    expect(refitSplit(split, 1200)).toEqual([{ method: 'cash', amount: 300 }, { method: 'gcash', amount: 900 }])
    expect(refitSplit(split, 500)).toEqual([{ method: 'cash', amount: 300 }, { method: 'gcash', amount: 200 }])
  })
  it('falls back to the first method when the last part would vanish', () => {
    expect(refitSplit(split, 300)).toEqual([{ method: 'cash', amount: 300 }])
  })
})
