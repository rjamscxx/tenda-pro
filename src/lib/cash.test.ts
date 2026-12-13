import { describe, it, expect } from 'vitest'
import { quickCashAmounts, changeDue, pesosToCents } from './cash'

describe('quickCashAmounts', () => {
  it('offers exact, round-ups and bills above the total', () => {
    expect(quickCashAmounts(37500)).toEqual([37500, 40000, 50000, 100000])
  })
  it('keeps five at most and none below the total', () => {
    expect(quickCashAmounts(1200)).toEqual([1200, 2000, 5000, 10000, 20000])
  })
  it('returns nothing for an empty cart', () => {
    expect(quickCashAmounts(0)).toEqual([])
  })
  it('does not repeat an exact round total', () => {
    expect(quickCashAmounts(50000)).toEqual([50000, 100000])
  })
})

describe('changeDue', () => {
  it('gives back the difference', () => {
    expect(changeDue(37500, 50000)).toBe(12500)
    expect(changeDue(37500, 37500)).toBe(0)
  })
  it('is null when cash is short', () => {
    expect(changeDue(37500, 30000)).toBeNull()
    expect(changeDue(37500, NaN)).toBeNull()
  })
})

describe('pesosToCents', () => {
  it('reads pesos with commas and a peso sign', () => {
    expect(pesosToCents('500')).toBe(50000)
    expect(pesosToCents('₱1,000.50')).toBe(100050)
  })
  it('is NaN for empty or bad input', () => {
    expect(pesosToCents('')).toBeNaN()
    expect(pesosToCents('abc')).toBeNaN()
    expect(pesosToCents('-5')).toBeNaN()
  })
})
