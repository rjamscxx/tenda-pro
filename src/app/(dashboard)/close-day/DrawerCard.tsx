'use client'

import { useState, useTransition } from 'react'
import { saveDayClose, type SaveCloseResult } from './actions'
import { pesosToCents } from '@/lib/cash'
import { drawerCheck } from '@/lib/payments'
import { formatCurrency } from '@/lib/utils'
import { useToast } from '@/components/ui/Toast'

export interface SavedClose {
  openingFloat: number
  cashOut: number
  countedCash: number
  expectedCash: number
  difference: number
  note: string | null
  closedBy: string | null
  closedAt: string
}

function peso(cents: number) {
  return cents ? String(cents / 100) : ''
}

function StatusPill({ difference }: { difference: number }) {
  const balanced = Math.abs(difference) <= 100
  const cls = balanced
    ? 'bg-success/12 text-success border-success/25'
    : difference > 0
      ? 'bg-warn/12 text-warn border-warn/25'
      : 'bg-danger/10 text-danger border-danger/25'
  const label = balanced ? 'Balanced' : difference > 0 ? `${formatCurrency(difference)} over` : `${formatCurrency(-difference)} short`
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold ${cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${balanced ? 'bg-success' : difference > 0 ? 'bg-warn' : 'bg-danger'}`} />
      {label}
    </span>
  )
}

/**
 * The cash drawer count. The owner sees what should be in the drawer as they
 * type. Staff count blind: the expected amount shows only after they save,
 * which is how a fair count works.
 */
export default function DrawerCard({
  ready, isOwner, cashSales, defaultFloat, saved,
}: {
  ready: boolean
  isOwner: boolean
  cashSales: number | null // null for staff, so the count is blind
  defaultFloat: number
  saved: SavedClose | null
}) {
  const toast = useToast()
  const [pending, startTransition] = useTransition()
  const [floatVal, setFloatVal] = useState(peso(saved?.openingFloat ?? defaultFloat))
  const [outVal, setOutVal] = useState(peso(saved?.cashOut ?? 0))
  const [countVal, setCountVal] = useState('')
  const [note, setNote] = useState(saved?.note ?? '')
  const [result, setResult] = useState<Extract<SaveCloseResult, { ok: true }> | null>(null)
  const [editing, setEditing] = useState(!saved)

  const openingFloat = floatVal.trim() === '' ? 0 : pesosToCents(floatVal)
  const cashOut = outVal.trim() === '' ? 0 : pesosToCents(outVal)
  const counted = pesosToCents(countVal)
  const valid = Number.isFinite(openingFloat) && Number.isFinite(cashOut) && Number.isFinite(counted)
  const live = isOwner && cashSales !== null && valid
    ? drawerCheck({ openingFloat, cashSales, cashOut, counted })
    : null

  function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) { toast('Enter the cash you counted.', 'error'); return }
    startTransition(async () => {
      const res = await saveDayClose({ openingFloat, cashOut, counted, note })
      if (!res.ok) { toast(res.error, 'error'); return }
      setResult(res)
      setEditing(false)
      setCountVal('')
      toast(res.status === 'balanced' ? 'Drawer balanced' : res.status === 'over' ? 'Saved · drawer is over' : 'Saved · drawer is short', res.status === 'balanced' ? 'info' : 'error')
    })
  }

  const shown = result
    ? { expected: result.expected, counted: result.expected + result.difference, difference: result.difference }
    : saved
      ? { expected: saved.expectedCash, counted: saved.countedCash, difference: saved.difference }
      : null

  const inputCls = 'w-full pl-7 pr-3 py-2.5 rounded-xl bg-canvas border border-hair text-ink text-sm tabular focus:border-accent focus:ring-2 focus:ring-accent/15 outline-none transition-shadow'

  return (
    <section className="card-enter card-d1 glass rounded-2xl p-5 sm:p-6 relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-accent/50 via-accent to-accent/50" />
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-accent">Cash drawer</p>
          <h2 className="text-lg font-semibold text-ink tracking-tight mt-0.5">
            {shown && !editing ? 'Today\'s count is saved' : 'Count the cash before you close'}
          </h2>
          {!ready && (
            <p className="text-xs text-warn mt-1">Saving a count needs a quick database update first.</p>
          )}
        </div>
        {shown && !editing && <StatusPill difference={shown.difference} />}
      </div>

      {shown && !editing ? (
        <div className="mt-4 space-y-4">
          <dl className="grid grid-cols-3 gap-3">
            {[
              ['Expected', shown.expected],
              ['Counted', shown.counted],
              ['Difference', shown.difference],
            ].map(([label, v]) => (
              <div key={label as string} className="rounded-xl bg-surface-2/60 border border-hair px-3 py-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-widest text-ink-4">{label}</dt>
                <dd className={`mt-1 text-base sm:text-lg font-semibold tabular ${
                  label === 'Difference'
                    ? (Math.abs(v as number) <= 100 ? 'text-success' : (v as number) > 0 ? 'text-warn' : 'text-danger')
                    : 'text-ink'
                }`}>
                  {label === 'Difference' && (v as number) > 0 ? '+' : ''}{formatCurrency(v as number)}
                </dd>
              </div>
            ))}
          </dl>
          {saved?.closedBy && !result && (
            <p className="text-xs text-ink-4">
              Counted by {saved.closedBy} at {new Date(saved.closedAt).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })}
              {saved.note ? <> · <span className="italic">{saved.note}</span></> : null}
            </p>
          )}
          <button
            type="button"
            onClick={() => { setEditing(true); setResult(null) }}
            className="px-3.5 py-2 rounded-xl bg-surface-2 border border-hair text-ink-2 hover:text-ink hover:bg-surface-3 text-xs font-medium transition-colors active:scale-[0.97] no-print"
          >
            Count again
          </button>
        </div>
      ) : (
        <form onSubmit={handleSave} className="mt-4 space-y-4 no-print">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-ink-3">Opening float</span>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-4 text-sm">₱</span>
                <input inputMode="decimal" value={floatVal} onChange={e => setFloatVal(e.target.value)} placeholder="0" className={inputCls} />
              </div>
              <span className="block text-[11px] text-ink-4">Cash in the drawer at opening</span>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-ink-3">Paid out</span>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-4 text-sm">₱</span>
                <input inputMode="decimal" value={outVal} onChange={e => setOutVal(e.target.value)} placeholder="0" className={inputCls} />
              </div>
              <span className="block text-[11px] text-ink-4">Cash taken out today, like palengke runs</span>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-semibold text-ink">Cash counted</span>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-4 text-sm">₱</span>
                <input inputMode="decimal" autoFocus={!saved} value={countVal} onChange={e => setCountVal(e.target.value)} placeholder="Count the drawer" className={`${inputCls} border-accent/40 font-semibold`} />
              </div>
              <span className="block text-[11px] text-ink-4">Bills and coins in the drawer now</span>
            </label>
          </div>

          {isOwner && ready && cashSales !== null && (
            <div className="flex items-center justify-between gap-3 flex-wrap rounded-xl bg-surface-2/50 border border-hair px-4 py-3">
              <p className="text-sm text-ink-3">
                Expected <span className="tabular font-semibold text-ink">{formatCurrency(live?.expected ?? (Number.isFinite(openingFloat) && Number.isFinite(cashOut) ? openingFloat + cashSales - cashOut : cashSales))}</span>
                <span className="text-ink-4"> · {formatCurrency(cashSales)} cash sales today</span>
              </p>
              {live && countVal.trim() !== '' && <StatusPill difference={live.difference} />}
            </div>
          )}

          <input
            value={note}
            onChange={e => setNote(e.target.value)}
            maxLength={300}
            placeholder="Note (optional), e.g. ₱20 coin jar not counted"
            className="w-full px-3 py-2.5 rounded-xl bg-canvas border border-hair text-ink text-sm focus:border-accent outline-none"
          />

          <div className="flex items-center gap-2">
            <button type="submit" disabled={pending || countVal.trim() === '' || !ready} className="px-5 py-2.5 btn-primary rounded-xl text-sm font-semibold disabled:opacity-50">
              {pending ? 'Saving…' : 'Save count'}
            </button>
            {saved && (
              <button type="button" onClick={() => setEditing(false)} className="px-4 py-2.5 rounded-xl text-sm text-ink-3 hover:text-ink transition-colors">
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}
