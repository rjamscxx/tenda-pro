import { describe, expect, it } from 'vitest'
import { parseExportRange, daysBetween, localDay } from './exportRange'

const TZ = 'Asia/Manila'

describe('parseExportRange', () => {
  it('reads a month as the venue’s local days', () => {
    const r = parseExportRange({ month: '2026-12' }, TZ)
    if ('error' in r) throw new Error(r.error)
    expect(r.from).toBe('2026-12-01')
    expect(r.to).toBe('2026-12-31')
    expect(r.start.toISOString()).toBe('2026-11-30T16:00:00.000Z')
    expect(r.end.toISOString()).toBe('2026-12-31T16:00:00.000Z')
    expect(r.label).toBe('2026-12')
  })
  it('defaults to this month', () => {
    const r = parseExportRange({}, TZ, new Date('2026-02-10T03:00:00Z'))
    if ('error' in r) throw new Error(r.error)
    expect(r.from).toBe('2026-02-01')
    expect(r.to).toBe('2026-02-28')
  })
  it('reads a from/to pair, end day included', () => {
    const r = parseExportRange({ from: '2026-12-01', to: '2026-12-15' }, TZ)
    if ('error' in r) throw new Error(r.error)
    expect(r.end.toISOString()).toBe('2026-12-15T16:00:00.000Z')
    expect(r.label).toBe('2026-12-01_to_2026-12-15')
  })
  it('refuses bad input', () => {
    expect('error' in parseExportRange({ month: '2026-13' }, TZ)).toBe(true)
    expect('error' in parseExportRange({ month: 'x' }, TZ)).toBe(true)
    expect('error' in parseExportRange({ from: '2026-02-31', to: '2026-03-01' }, TZ)).toBe(true)
    expect('error' in parseExportRange({ from: '2026-12-10', to: '2026-12-01' }, TZ)).toBe(true)
    expect('error' in parseExportRange({ from: '2025-01-01', to: '2026-12-31' }, TZ)).toBe(true)
    expect('error' in parseExportRange({ from: '2026-12-01' }, TZ)).toBe(true)
  })
})

describe('helpers', () => {
  it('lists every day in a range', () => {
    expect(daysBetween('2026-02-27', '2026-03-02')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02'])
  })
  it('puts a late-night sale on the local day', () => {
    expect(localDay(new Date('2026-12-13T17:30:00Z'), TZ)).toBe('2026-12-14')
  })
})
