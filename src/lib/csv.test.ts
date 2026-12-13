import { describe, expect, it } from 'vitest'
import { csvCell, toCsv, pesos } from './csv'

describe('csvCell', () => {
  it('quotes text and doubles inner quotes', () => {
    expect(csvCell('Aling "Nena"')).toBe('"Aling ""Nena"""')
  })
  it('keeps numbers bare so a sheet can sum them', () => {
    expect(csvCell(125.5)).toBe('125.5')
    expect(csvCell(-40)).toBe('-40')
    expect(csvCell(Number.NaN)).toBe('')
  })
  it('turns text that looks like a formula into plain text', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"')
    expect(csvCell('+639171234567')).toBe('"\'+639171234567"')
    expect(csvCell('-5 kg')).toBe('"\'-5 kg"')
    expect(csvCell('@sum')).toBe('"\'@sum"')
  })
  it('writes empty cells for missing values and Yes/No for flags', () => {
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
    expect(csvCell(true)).toBe('Yes')
  })
})

describe('toCsv', () => {
  it('starts with a byte-order mark and uses CRLF', () => {
    const out = toCsv(['Date', 'Total'], [['2026-12-13', 120]])
    expect(out.startsWith('﻿')).toBe(true)
    expect(out).toBe('﻿"Date","Total"\r\n"2026-12-13",120\r\n')
  })
  it('keeps commas and new lines inside a quoted cell', () => {
    const out = toCsv(['Note'], [['extra rice, no onions\nthanks']])
    expect(out).toContain('"extra rice, no onions\nthanks"')
  })
})

describe('pesos', () => {
  it('turns centavos into pesos', () => {
    expect(pesos(12550)).toBe(125.5)
    expect(pesos(0)).toBe(0)
  })
})
