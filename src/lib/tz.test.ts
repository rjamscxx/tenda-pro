import { describe, it, expect } from 'vitest'
import { zonedMidnight, zonedParts, zonedDayStart } from './tz'

describe('time-zone day boundaries', () => {
  it('puts Manila midnight at 16:00 UTC the day before', () => {
    expect(zonedMidnight('Asia/Manila', 2026, 11, 13).toISOString()).toBe('2026-12-12T16:00:00.000Z')
  })

  it('rolls days and months over like Date.UTC', () => {
    expect(zonedMidnight('Asia/Manila', 2026, 11, 13 - 29).toISOString()).toBe('2026-11-13T16:00:00.000Z')
    expect(zonedMidnight('Asia/Manila', 2026, 11 - 1, 1).toISOString()).toBe('2026-10-31T16:00:00.000Z')
    expect(zonedMidnight('Asia/Manila', 2027, 0, 0).toISOString()).toBe('2026-12-30T16:00:00.000Z')
  })

  it('counts a 7:30 AM Manila sale as today, not yesterday', () => {
    const now = new Date('2026-12-13T10:30:00Z')          // 6:30 PM in Manila
    const breakfast = new Date('2026-12-12T23:30:00Z')    // 7:30 AM in Manila, Dec 13
    const today = zonedDayStart('Asia/Manila', now)
    const tomorrow = zonedDayStart('Asia/Manila', now, 1)
    expect(breakfast >= today && breakfast < tomorrow).toBe(true)
  })

  it('reads the Manila calendar date and weekday of an instant', () => {
    const p = zonedParts(new Date('2026-12-12T17:00:00Z'), 'Asia/Manila') // 1 AM Sunday Dec 13
    expect([p.year, p.month, p.day, p.hour, p.weekday]).toEqual([2026, 11, 13, 1, 0])
  })

  it('handles a daylight-saving zone', () => {
    // New York: EDT (UTC-4) on Jul 4, EST (UTC-5) on Dec 25.
    expect(zonedMidnight('America/New_York', 2026, 6, 4).toISOString()).toBe('2026-07-04T04:00:00.000Z')
    expect(zonedMidnight('America/New_York', 2026, 11, 25).toISOString()).toBe('2026-12-25T05:00:00.000Z')
  })
})
