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
