import { formatCurrency } from '@/lib/utils'
import { PAYMENT_LABEL, PAYMENT_METHODS, type PaymentTotals } from '@/lib/payments'

const DOT: Record<string, string> = {
  cash: 'bg-success', gcash: 'bg-sky-500', maya: 'bg-emerald-400', card: 'bg-violet-400', other: 'bg-ink-4', none: 'bg-hair-2',
}

/**
 * Money in by payment method, as a stacked bar and one row per method with
 * an amount. `notRecorded` is paid money with no method on file (sales from
 * before payment tracking), shown so the rows still add up to the total.
 */
export default function PaymentBreakdown({
  totals, notRecorded = 0, title = 'Payments', compact = false,
}: {
  totals: PaymentTotals
  notRecorded?: number
  title?: string
  compact?: boolean
}) {
  const rows = [
    ...PAYMENT_METHODS.map(m => ({ key: m as string, label: PAYMENT_LABEL[m], amount: totals[m] })),
    { key: 'none', label: 'Not recorded', amount: Math.max(0, notRecorded) },
  ].filter(r => r.amount > 0)
  const total = rows.reduce((s, r) => s + r.amount, 0)

  return (
    <section className={`glass rounded-2xl ${compact ? 'p-4' : 'p-5'}`}>
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-ink-3">{title}</p>
        <p className="text-sm tabular font-semibold text-ink">{formatCurrency(total)}</p>
      </div>
      {total === 0 ? (
        <p className="text-sm text-ink-4 py-3 text-center">No payments yet.</p>
      ) : (
        <>
          <div className="flex h-2 rounded-full overflow-hidden bg-surface-3 gap-[2px]" aria-hidden="true">
            {rows.map(r => (
              <div key={r.key} className={`${DOT[r.key]} h-full`} style={{ width: `${(r.amount / total) * 100}%` }} />
            ))}
          </div>
          <ul className={`mt-3 grid ${compact ? 'grid-cols-2 gap-x-4 gap-y-1.5' : 'grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2'}`}>
            {rows.map(r => (
              <li key={r.key} className="flex items-center gap-2 text-sm min-w-0">
                <span className={`w-2 h-2 rounded-full shrink-0 ${DOT[r.key]}`} />
                <span className={`flex-1 truncate ${r.key === 'none' ? 'text-ink-4' : 'text-ink-2'}`}>{r.label}</span>
                <span className="tabular text-ink font-medium">{formatCurrency(r.amount)}</span>
                {!compact && <span className="tabular text-[11px] text-ink-4 w-10 text-right">{Math.round((r.amount / total) * 100)}%</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
