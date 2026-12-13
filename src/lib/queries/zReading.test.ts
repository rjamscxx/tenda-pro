import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/db', () => ({ db: {} }))
import { isZDate } from './zReading'

describe('isZDate', () => {
  it('accepts a real day up to today', () => {
    expect(isZDate('2026-12-13', '2026-12-13')).toBe(true)
    expect(isZDate('2025-02-28', '2026-12-13')).toBe(true)
  })
  it('rejects a future day, a made-up day and other text', () => {
    expect(isZDate('2026-12-14', '2026-12-13')).toBe(false)
    expect(isZDate('2026-02-30', '2026-12-13')).toBe(false)
    expect(isZDate('13/12/2026', '2026-12-13')).toBe(false)
    expect(isZDate("2026-12-13' or 1=1", '2026-12-13')).toBe(false)
  })
})

describe('summarizeAdjustments', () => {
  it('is null before the database update', async () => {
    const { summarizeAdjustments } = await import('./zReading')
    expect(summarizeAdjustments(null)).toBeNull()
  })

  it('totals senior, PWD, other discounts and service charge', async () => {
    const { summarizeAdjustments } = await import('./zReading')
    const row = (kind: string, o: Partial<Record<string, string>>) => ({
      kind, count: '1', regular: '0', statutory: '0', vatRemoved: '0', vatExemptSales: '0', service: '0', serviceCount: '0', ...o,
    })
    const s = summarizeAdjustments([
      row('senior', { count: '2', statutory: '20000', vatRemoved: '12000', vatExemptSales: '100000' }),
      row('pwd', { statutory: '5000', vatExemptSales: '25000' }),
      row('regular', { count: '3', regular: '1500', service: '1000', serviceCount: '1' }),
      row('none', { count: '4', service: '2000', serviceCount: '2' }),
    ])!
    expect(s.senior).toEqual({ count: 2, total: 32000, vatRemoved: 12000 })
    expect(s.pwd).toEqual({ count: 1, total: 5000, vatRemoved: 0 })
    expect(s.regular).toEqual({ count: 3, total: 1500 })
    expect(s.service).toEqual({ count: 3, total: 3000 })
    expect(s.vatExemptSales).toBe(125000)
  })
})
