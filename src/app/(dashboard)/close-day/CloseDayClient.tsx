'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { emailCloseOut } from './actions'
import { settleAllUnpaid } from '../sales/actions'
import { formatCurrency } from '@/lib/utils'
import { useToast } from '@/components/ui/Toast'
import PaymentBreakdown from '@/components/ui/PaymentBreakdown'
import { PAYMENT_LABEL, PAYMENT_METHODS, type PaymentMethod, type PaymentTotals } from '@/lib/payments'
import type { SavedClose } from './DrawerCard'

interface Kpi {
  revenue: number; tickets: number; unpaid: number; cogs: number;
  expenses: number; waste: number; net: number; today: string;
}
interface TopSeller { dishName: string; qty: number; revenue: number }
interface Expense { id: string; category: string; amount: number; vendor: string | null; note: string | null }
interface WasteRow { id: string; ingredientName: string; qty: string; unit: string; reason: string; estimatedCost: number }
interface OpenTab { id: string; soldAt: string; total: number; customerName: string | null; note: string | null; channel: string }

export default function CloseDayClient({
  venueName, today, kpi, topSellers, expenses, waste, openTabs, drawer, payments, paymentsReady, recentCloses,
}: {
  drawer: React.ReactNode
  payments: PaymentTotals
  paymentsReady: boolean
  recentCloses: (SavedClose & { date: string })[]
  venueName: string
  ownerEmail: string | null
  ownerName: string | null
  today: string
  kpi: Kpi
  topSellers: TopSeller[]
  expenses: Expense[]
  waste: WasteRow[]
  openTabs: OpenTab[]
}) {
  const toast = useToast()
  const [sending, setSending] = useState(false)
  const [, startTransition] = useTransition()
  const [emailedTo, setEmailedTo] = useState<string | null>(null)
  const [settled, setSettled] = useState(false)
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('cash')
  const recorded = PAYMENT_METHODS.reduce((sum, m) => sum + payments[m], 0)
  // Paid sales today with no method on file: sold before payment tracking.
  const notRecorded = paymentsReady ? Math.max(0, kpi.revenue - kpi.unpaid - recorded) : kpi.revenue - kpi.unpaid

  const foodCostPct  = kpi.revenue > 0 ? (kpi.cogs / kpi.revenue * 100).toFixed(1) : '—'
  const marginPct    = kpi.revenue > 0 ? ((kpi.revenue - kpi.cogs) / kpi.revenue * 100).toFixed(1) : '—'
  const netClass     = kpi.net > 0 ? 'text-success' : kpi.net < 0 ? 'text-danger' : 'text-ink-3'

  const dateLabel = new Date(`${today}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
  })

  async function handleEmail() {
    setSending(true)
    const res = await emailCloseOut()
    setSending(false)
    if (res?.error) { toast(res.error, 'error'); return }
    if (res?.ok) {
      setEmailedTo(res.to ?? null)
      toast('Close-out emailed', 'info')
    }
  }

  function handleSettle() {
    if (settled) return
    if (!confirm(`Mark ${openTabs.length} open tab${openTabs.length === 1 ? '' : 's'} as paid by ${PAYMENT_LABEL[settleMethod]} (${formatCurrency(kpi.unpaid)})?`)) return
    setSettled(true)
    startTransition(() => {
      settleAllUnpaid(settleMethod).then(({ settled: n }) => {
        toast(`Settled ${n}`, 'info')
      }).catch(() => {
        setSettled(false)
        toast('Settle failed', 'error')
      })
    })
  }

  function handlePrint() {
    window.print()
  }

  return (
    <div className="p-6 max-w-4xl mx-auto w-full space-y-6">

      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #close-day-printable, #close-day-printable * { visibility: visible !important; }
          #close-day-printable { position: fixed !important; inset: 0 !important; padding: 24px !important; background: #fff !important; color: #000 !important; }
          .no-print { display: none !important; }
        }
      `}</style>

      {/* Header */}
      <div className="card-enter card-d0 glass rounded-xl px-5 py-4 flex items-center justify-between gap-3 flex-wrap no-print">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-accent-dim flex items-center justify-center shrink-0 text-accent">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.4"/>
              <path d="M5 8l2.5 2.5L11 5.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-accent">Close of day</p>
            <h1 className="text-xl font-semibold text-ink tracking-tight">{venueName}</h1>
            <p className="text-sm text-ink-3 mt-0.5">{dateLabel} · {kpi.tickets} {kpi.tickets === 1 ? 'sale' : 'sales'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link href="/dashboard" className="px-3 py-2 rounded-lg bg-surface-2 border border-hair text-ink-3 hover:text-ink hover:bg-surface-3 text-xs font-medium transition-colors active:scale-[0.97]">
            ← Dashboard
          </Link>
          <button
            onClick={handlePrint}
            className="px-3 py-2 rounded-lg bg-surface-2 border border-hair text-ink-3 hover:text-ink hover:bg-surface-3 text-xs font-medium transition-colors active:scale-[0.97]"
          >
            Print
          </button>
          <Link
            href="/close-day/z-reading"
            className="px-3 py-2 rounded-lg bg-surface-2 border border-hair text-ink-3 hover:text-ink hover:bg-surface-3 text-xs font-medium transition-colors active:scale-[0.97]"
          >
            Z-reading
          </Link>
          <Link
            href="/close-day/discount-book"
            className="px-3 py-2 rounded-lg bg-surface-2 border border-hair text-ink-3 hover:text-ink hover:bg-surface-3 text-xs font-medium transition-colors active:scale-[0.97]"
          >
            Senior &amp; PWD book
          </Link>
          <button
            onClick={handleEmail}
            disabled={sending}
            className="px-4 py-2 rounded-lg btn-primary text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
          >
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <rect x="2" y="3" width="10" height="8" rx="1" stroke="currentColor" strokeWidth="1.3"/>
              <path d="M2 4l5 4 5-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            {sending ? 'Sending…' : 'Email me this'}
          </button>
        </div>
      </div>
      {emailedTo && (
        <p className="text-xs text-success no-print">✓ Sent to {emailedTo}</p>
      )}

      {/* Printable area */}
      <div id="close-day-printable" className="space-y-6">

        {drawer}

        {/* Hero net profit card */}
        <div className="card-enter card-d1 glass rounded-2xl p-6 sm:p-8 text-center relative overflow-hidden">
          <div className={`absolute inset-x-0 top-0 h-[3px] ${kpi.net >= 0 ? 'bg-gradient-to-r from-success/70 to-success' : 'bg-gradient-to-r from-danger/70 to-danger'}`} />
          <p className="text-[11px] font-semibold uppercase tracking-widest text-ink-3">Net profit today</p>
          <p className={`text-5xl font-bold tabular mt-2 ${netClass}`}>{formatCurrency(kpi.net)}</p>
          <p className="text-xs text-ink-4 mt-2">
            from {formatCurrency(kpi.revenue)} revenue · {foodCostPct}% food cost · {marginPct}% gross margin
          </p>
        </div>

        {/* P&L breakdown */}
        <section className="card-enter card-d2 glass rounded-2xl p-5 sm:p-6">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-ink-3 mb-3">P&L</p>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-hair">
              <tr>
                <td className="py-2.5 text-ink">Revenue</td>
                <td className="py-2.5 text-right tabular font-semibold text-success">{formatCurrency(kpi.revenue)}</td>
              </tr>
              <tr>
                <td className="py-2.5 text-ink-3 pl-4">Food cost (COGS)</td>
                <td className="py-2.5 text-right tabular text-ink-2">− {formatCurrency(kpi.cogs)}</td>
              </tr>
              <tr>
                <td className="py-2.5 text-ink-3 pl-4">Other expenses</td>
                <td className="py-2.5 text-right tabular text-ink-2">− {formatCurrency(kpi.expenses)}</td>
              </tr>
              <tr>
                <td className="py-2.5 text-ink-3 pl-4">Waste</td>
                <td className="py-2.5 text-right tabular text-ink-2">− {formatCurrency(kpi.waste)}</td>
              </tr>
              <tr className="border-t border-hair-2">
                <td className="py-3 font-bold text-ink">Net profit</td>
                <td className={`py-3 text-right tabular font-bold text-base ${netClass}`}>{formatCurrency(kpi.net)}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <div className="card-enter card-d2">
          <PaymentBreakdown title="Paid today by method" totals={payments} notRecorded={notRecorded} />
        </div>

        {/* Open tabs (the most important section — Lina shouldn't forget these) */}
        {openTabs.length > 0 && !settled && (
          <section className="rounded-2xl p-5 sm:p-6 border border-warn/40 bg-warn/5">
            <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-widest text-warn">⚠ Open tabs ({openTabs.length})</p>
                <p className="text-sm text-ink-3 mt-1">Total <span className="tabular font-semibold text-warn">{formatCurrency(kpi.unpaid)}</span> still uncollected.</p>
              </div>
              <div className="flex items-center gap-2 no-print">
                <select
                  value={settleMethod}
                  onChange={e => setSettleMethod(e.target.value as PaymentMethod)}
                  aria-label="Paid by"
                  className="px-2.5 py-2 rounded-lg bg-canvas border border-hair text-ink text-xs"
                >
                  {PAYMENT_METHODS.map(m => <option key={m} value={m}>{PAYMENT_LABEL[m]}</option>)}
                </select>
                <button
                  onClick={handleSettle}
                  className="px-4 py-2 rounded-lg btn-primary text-xs font-semibold transition-colors active:scale-[0.97]"
                >
                  Settle all
                </button>
              </div>
            </div>
            <ul className="divide-y divide-warn/20">
              {openTabs.map(t => (
                <li key={t.id} className="py-2 flex items-center gap-3 text-sm">
                  <span className="text-ink-3 tabular text-xs">
                    {new Date(t.soldAt).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="flex-1 text-ink font-medium truncate">
                    {t.customerName || <span className="italic text-ink-4">(no name)</span>}
                  </span>
                  {t.note && <span className="text-xs text-ink-4 italic truncate max-w-[200px]">{t.note}</span>}
                  <span className="tabular font-semibold text-warn">{formatCurrency(t.total)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Top sellers + expenses + waste in a 2-column on desktop */}
        <div className="card-enter card-d3 grid grid-cols-1 lg:grid-cols-2 gap-4">

          <section className="glass rounded-2xl p-5">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-ink-3 mb-3">Top sellers</p>
            {topSellers.length === 0 ? (
              <p className="text-sm text-ink-4 py-4 text-center">No sales today yet.</p>
            ) : (
              <ul className="divide-y divide-hair">
                {topSellers.map(s => (
                  <li key={s.dishName} className="py-2 flex items-center gap-2 text-sm">
                    <span className="flex-1 text-ink truncate">{s.dishName}</span>
                    <span className="tabular text-ink-3 text-xs">×{s.qty}</span>
                    <span className="tabular text-accent font-semibold w-20 text-right">{formatCurrency(s.revenue)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="glass rounded-2xl p-5">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-ink-3 mb-3">
              Expenses today {expenses.length > 0 && <span className="text-ink-4 normal-case font-normal">({expenses.length})</span>}
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-ink-4 py-4 text-center">No expenses logged today.</p>
            ) : (
              <ul className="divide-y divide-hair">
                {expenses.map(e => (
                  <li key={e.id} className="py-2 flex items-center gap-2 text-sm">
                    <span className="flex-1 text-ink truncate">
                      <span className="capitalize">{e.category}</span>
                      {e.vendor && <span className="text-ink-4"> · {e.vendor}</span>}
                    </span>
                    <span className="tabular text-ink font-medium">{formatCurrency(e.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {waste.length > 0 && (
            <section className="glass rounded-2xl p-5 lg:col-span-2">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-ink-3 mb-3">
                Waste ({waste.length}) · {formatCurrency(kpi.waste)} lost
              </p>
              <ul className="divide-y divide-hair">
                {waste.map(w => (
                  <li key={w.id} className="py-2 flex items-center gap-2 text-sm">
                    <span className="flex-1 text-ink truncate">
                      {w.ingredientName}
                      <span className="text-ink-4 uppercase ml-1.5 text-xs tracking-wider">{w.qty}{w.unit}</span>
                      <span className="text-ink-4 ml-1.5 text-xs capitalize">· {w.reason}</span>
                    </span>
                    <span className="tabular text-danger font-medium">{formatCurrency(w.estimatedCost)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>


        {recentCloses.length > 0 && (
          <section className="glass rounded-2xl p-5 no-print">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-ink-3 mb-3">Past drawer counts</p>
            <ul className="divide-y divide-hair">
              {recentCloses.map(c => {
                const balanced = Math.abs(c.difference) <= 100
                return (
                  <li key={c.date} className="py-2.5 flex items-center gap-3 text-sm">
                    <span className="w-24 shrink-0 text-ink-2">
                      {new Date(`${c.date}T12:00:00+08:00`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })}
                    </span>
                    <span className="flex-1 min-w-0 text-ink-4 text-xs truncate">
                      {c.closedBy ? `by ${c.closedBy}` : ''}{c.note ? ` · ${c.note}` : ''}
                    </span>
                    <span className="tabular text-ink-3 hidden sm:inline">{formatCurrency(c.countedCash)}</span>
                    <span className={`tabular font-semibold w-24 text-right ${balanced ? 'text-success' : c.difference > 0 ? 'text-warn' : 'text-danger'}`}>
                      {balanced ? 'Balanced' : `${c.difference > 0 ? '+' : '−'}${formatCurrency(Math.abs(c.difference))}`}
                    </span>
                    <Link
                      href={`/close-day/z-reading?date=${c.date}`}
                      className="shrink-0 text-xs font-medium text-ink-4 hover:text-accent transition-colors"
                      aria-label={`Z-reading for ${c.date}`}
                    >
                      Z-reading
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

      </div>
    </div>
  )
}
