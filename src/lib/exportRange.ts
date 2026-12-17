import { zonedMidnight, zonedParts } from '@/lib/tz'

// Which days an export covers. A month ("2026-12") or a from/to pair of days
// ("2026-12-01" to "2026-12-15"), read as the venue's own calendar days.

export const EXPORT_KINDS = ['sales', 'expenses', 'daily', 'discounts'] as const
export type ExportKind = typeof EXPORT_KINDS[number]

export interface ExportRange {
  /** First day, YYYY-MM-DD. */
  from: string
  /** Last day, YYYY-MM-DD, included. */
  to: string
  /** Local midnight of the first day. */
  start: Date
  /** Local midnight after the last day (excluded). */
  end: Date
  /** For file names: "2026-12" or "2026-12-01_to_2026-12-15". */
  label: string
}

const MONTH = /^(\d{4})-(\d{2})$/
const DAY   = /^(\d{4})-(\d{2})-(\d{2})$/
const MAX_DAYS = 366

function ymd(y: number, m0: number, d: number): string {
  const dt = new Date(Date.UTC(y, m0, d))
  return dt.toISOString().slice(0, 10)
}

function parseDay(s: string | null): [number, number, number] | null {
  const m = s ? DAY.exec(s) : null
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])]
  // Reject days that roll over, like 2026-02-31.
  if (ymd(y, mo, d) !== s) return null
  return [y, mo, d]
}

export function parseExportRange(
  params: { month?: string | null; from?: string | null; to?: string | null },
  timeZone: string,
  now: Date = new Date(),
): ExportRange | { error: string } {
  const from = parseDay(params.from ?? null)
  const to   = parseDay(params.to ?? null)
  if (params.from || params.to) {
    if (!from || !to) return { error: 'Pick a start and end day.' }
    const days = (Date.UTC(...to) - Date.UTC(...from)) / 86_400_000
    if (days < 0) return { error: 'The end day is before the start day.' }
    if (days >= MAX_DAYS) return { error: 'Pick a year or less at a time.' }
    const f = ymd(...from), t = ymd(...to)
    return {
      from: f, to: t,
      start: zonedMidnight(timeZone, ...from),
      end:   zonedMidnight(timeZone, to[0], to[1], to[2] + 1),
      label: `${f}_to_${t}`,
    }
  }

  let y: number, m0: number
  const m = params.month ? MONTH.exec(params.month) : null
  if (params.month && !m) return { error: 'Pick a month.' }
  if (m) {
    y = Number(m[1]); m0 = Number(m[2]) - 1
    if (m0 < 0 || m0 > 11) return { error: 'Pick a month.' }
  } else {
    const p = zonedParts(now, timeZone)
    y = p.year; m0 = p.month
  }
  const last = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate()
  return {
    from: ymd(y, m0, 1), to: ymd(y, m0, last),
    start: zonedMidnight(timeZone, y, m0, 1),
    end:   zonedMidnight(timeZone, y, m0 + 1, 1),
    label: `${y}-${String(m0 + 1).padStart(2, '0')}`,
  }
}

/** The venue's calendar day of an instant, YYYY-MM-DD. */
export function localDay(date: Date, timeZone: string): string {
  return date.toLocaleDateString('en-CA', { timeZone })
}

/** Every day from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  const [fy, fm, fd] = from.split('-').map(Number)
  for (let i = 0; i < MAX_DAYS; i++) {
    const d = ymd(fy, fm - 1, fd + i)
    if (d > to) break
    out.push(d)
  }
  return out
}
