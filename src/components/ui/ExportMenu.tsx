'use client'

import { useEffect, useRef, useState } from 'react'

// One place to download the books: each sale, each expense, or a line per
// day, for any month. The files come from /api/export, which checks the
// owner and reads the whole month from the database, not just what's on screen.

const KINDS = [
  { kind: 'daily',    label: 'Daily totals',  hint: 'A line per day: revenue, GCash, cash, expenses, drawer' },
  { kind: 'sales',    label: 'Every sale',    hint: 'Date, items, total, how it was paid, who rang it up' },
  { kind: 'expenses', label: 'Every expense', hint: 'Date, category, vendor, amount' },
  { kind: 'discounts', label: 'Senior and PWD book', hint: 'Each senior or PWD sale with the ID used' },
] as const

export default function ExportMenu({
  defaultMonth,
  primary = false,
  extra,
}: {
  /** YYYY-MM the picker opens on. */
  defaultMonth: string
  primary?: boolean
  /** An extra download that the page builds itself, like the P&L summary. */
  extra?: { label: string; hint: string; onClick: () => void }
}) {
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(defaultMonth)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const onKey  = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const validMonth = /^\d{4}-\d{2}$/.test(month)

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => { if (!open) setMonth(defaultMonth); setOpen(!open) }}
        aria-expanded={open}
        aria-haspopup="menu"
        className={primary
          ? 'px-4 py-2 btn-primary rounded-lg text-sm flex items-center gap-2 shrink-0'
          : 'px-3 py-2 rounded-lg bg-surface-2 border border-hair text-ink-3 hover:text-ink hover:bg-surface-3 text-xs font-medium transition-colors active:scale-[0.97] flex items-center gap-1.5'}
      >
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
          <path d="M2 9v2.5h9V9M6.5 1v7M4 6l2.5 2.5L9 6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        Export
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full mt-2 z-40 w-80 rounded-2xl border border-hair bg-canvas shadow-xl shadow-black/10 p-2">
          <div className="px-2.5 pt-1.5 pb-2.5 space-y-2.5">
            <div>
              <p className="text-sm font-semibold text-ink">Download for your books</p>
              <p className="text-[11px] text-ink-4">Opens in Excel or Google Sheets</p>
            </div>
            <label className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 border border-hair pl-3 pr-1 py-1">
              <span className="text-xs text-ink-3">Month</span>
              <input
                type="month"
                value={month}
                onChange={e => setMonth(e.target.value)}
                className="px-2 py-1 rounded-lg bg-canvas border border-hair text-xs text-ink tabular"
              />
            </label>
          </div>
          <div className="space-y-0.5">
            {KINDS.map(k => (
              <a
                key={k.kind}
                role="menuitem"
                href={validMonth ? `/api/export?kind=${k.kind}&month=${month}` : undefined}
                aria-disabled={!validMonth}
                download
                onClick={() => setOpen(false)}
                className="flex items-start gap-3 px-2.5 py-2 rounded-xl hover:bg-surface-2 transition-colors"
              >
                <span className="mt-0.5 w-7 h-7 shrink-0 rounded-lg bg-accent-dim text-accent flex items-center justify-center">
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
                    <rect x="1.5" y="1.5" width="10" height="10" rx="2" stroke="currentColor" strokeWidth="1.2"/>
                    <path d="M1.5 5h10M5 5v6.5" stroke="currentColor" strokeWidth="1.2"/>
                  </svg>
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{k.label}</span>
                  <span className="block text-[11px] text-ink-4 leading-snug">{k.hint}</span>
                </span>
              </a>
            ))}
            {extra && (
              <button
                type="button"
                role="menuitem"
                onClick={() => { extra.onClick(); setOpen(false) }}
                className="w-full text-left flex items-start gap-3 px-2.5 py-2 rounded-xl hover:bg-surface-2 transition-colors"
              >
                <span className="mt-0.5 w-7 h-7 shrink-0 rounded-lg bg-surface-2 border border-hair text-ink-3 flex items-center justify-center">
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
                    <path d="M2 10.5V8M5 10.5V5M8 10.5V6.5M11 10.5V3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
                  </svg>
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{extra.label}</span>
                  <span className="block text-[11px] text-ink-4 leading-snug">{extra.hint}</span>
                </span>
              </button>
            )}
          </div>
          <p className="px-2.5 pt-2 pb-1 text-[11px] text-ink-4 border-t border-hair mt-1.5">
            Amounts are in pesos. Keep these with your receipts for BIR.
          </p>
        </div>
      )}
    </div>
  )
}
