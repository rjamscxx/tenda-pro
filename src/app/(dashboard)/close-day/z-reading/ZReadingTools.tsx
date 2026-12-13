'use client'

import { useRouter } from 'next/navigation'

/** Pick another day and print. */
export default function ZReadingTools({ date, today }: { date: string; today: string }) {
  const router = useRouter()
  return (
    <div className="flex items-center gap-2">
      <input
        type="date"
        value={date}
        max={today}
        onChange={e => { if (e.target.value) router.push(`/close-day/z-reading?date=${e.target.value}`) }}
        aria-label="Day"
        className="px-2.5 py-1.5 rounded-lg bg-surface-2 border border-hair text-xs text-ink tabular focus:outline-none focus:border-accent"
      />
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
