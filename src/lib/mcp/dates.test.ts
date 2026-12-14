import { describe, expect, it } from 'vitest'
import { daysBetween, eachDay, isIsoDate, pesos, rangeError, todayIn } from './dates'

describe('dates', () => {
  it('checks real calendar dates', () => {
    expect(isIsoDate('2026-12-13')).toBe(true)
    expect(isIsoDate('2026-02-30')).toBe(false)
    expect(isIsoDate('13/12/2026')).toBe(false)
  })
  it('counts days and limits ranges', () => {
    expect(daysBetween('2026-12-01', '2026-12-01')).toBe(0)
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30)
    expect(rangeError('2026-12-01', '2026-12-31')).toBeNull()
    expect(rangeError('2026-12-31', '2026-12-01')).not.toBeNull()
    expect(rangeError('2025-01-01', '2026-12-31')).not.toBeNull()
    expect(eachDay('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
  })
  it('uses the venue time zone for today', () => {
    // 16:30 UTC on the 13th is already the 14th in Manila.
    expect(todayIn('Asia/Manila', new Date('2026-12-13T16:30:00Z'))).toBe('2026-12-14')
  })
  it('turns centavos into pesos', () => {
    expect(pesos(12345)).toBe(123.45)
    expect(pesos('500')).toBe(5)
    expect(pesos(null)).toBe(0)
  })
})

describe('range limits', () => {
  it('counts both ends toward the limit', () => {
    expect(rangeError('2026-01-01', '2026-01-03', 3)).toBeNull()
    expect(rangeError('2026-01-01', '2026-01-04', 3)).toMatch(/4 days/)
  })
})
