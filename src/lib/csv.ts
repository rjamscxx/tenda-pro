// Spreadsheet-safe CSV for exports an owner opens in Excel or Google Sheets
// or hands to an accountant.
//
// - A byte-order mark so Excel reads ₱ and ñ as UTF-8.
// - CRLF line ends, which Excel expects.
// - Every text cell is quoted, and text that starts like a formula (= + - @,
//   tab or carriage return) gets a leading apostrophe, so a customer name
//   such as "=HYPERLINK(...)" from the online menu shows as text and never runs.
// - Numbers stay numbers so the sheet can add them up.

export type CsvCell = string | number | boolean | null | undefined

const FORMULA_START = /^[=+\-@\t\r]/

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  let text = value
  if (FORMULA_START.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function toCsv(header: string[], rows: CsvCell[][]): string {
  const lines = [header.map(h => csvCell(h)), ...rows.map(r => r.map(csvCell))]
  return '﻿' + lines.map(l => l.join(',')).join('\r\n') + '\r\n'
}

/** Centavos to a plain peso number with two decimals, for a sheet to sum. */
export function pesos(cents: number): number {
  return Math.round(cents) / 100
}
