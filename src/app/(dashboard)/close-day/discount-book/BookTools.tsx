'use client'

import { useRouter } from 'next/navigation'

/** Pick another month, download it, or print. */
export default function BookTools({ month, thisMonth }: { month: string; thisMonth: string }) {
  const router = useRouter()
  const btn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-2 border border-hair text-ink-3 hover:text-ink hover:bg-surface-3 text-xs font-medium transition-colors active:scale-[0.97]'
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <input
        type="month"
        value={month}
        max={thisMonth}
        onChange={e => { if (/^\d{4}-\d{2}$/.test(e.target.value)) router.push(`/close-day/discount-book?month=${e.target.value}`) }}
        aria-label="Month"
        className="px-2.5 py-1.5 rounded-lg bg-surface-2 border border-hair text-xs text-ink tabular focus:outline-none focus:border-accent"
      />
      <a href={`/api/export?kind=discounts&month=${month}`} className={btn} download>
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
          <path d="M2 9v2.5h9V9M6.5 1v7M4 6l2.5 2.5L9 6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        Export
      </a>
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 btn-primary rounded-lg text-xs font-semibold"
      >
        <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M3.5 5V2h7v3M3.5 10.5H2A.5.5 0 011.5 10V5.5A.5.5 0 012 5h10a.5.5 0 01.5.5V10a.5.5 0 01-.5.5h-1.5M3.5 8.5h7V12h-7V8.5z" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        Print
      </button>
    </div>
  )
}
