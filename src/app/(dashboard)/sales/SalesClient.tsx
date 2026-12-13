'use client'

import { useEffect, useOptimistic, useState, useTransition } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Modal from '@/components/ui/Modal'
import { logSale, updateSale, deleteSale, toggleSalePaid, settleAllUnpaid, getReprint, type ReprintData } from './actions'
import ReceiptSlip from '@/components/receipt/ReceiptSlip'
import { confirmOnlineOrder, rejectOnlineOrder } from '@/app/m/[venueId]/actions'
import { formatMoney as formatCurrency, parseCents } from '@/lib/utils'
import { useToast } from '@/components/ui/Toast'
import EmptyState from '@/components/ui/EmptyState'
import ExportMenu from '@/components/ui/ExportMenu'
import { useIsOwner } from '@/components/ui/Role'
import { formatReceiptNo } from '@/lib/receipts'
import { PAYMENT_LABEL, type PaymentMethod } from '@/lib/payments'

// The methods a cashier picks from. "Other" stays for records that came in
// another way, like a delivery app paying out later.
const PAY_CHOICES: PaymentMethod[] = ['cash', 'gcash', 'maya', 'card', 'other']

const CHANNELS = [
  { value: 'dine_in',  label: 'Dine-in' },
  { value: 'takeout',  label: 'Takeout' },
  { value: 'delivery', label: 'Delivery' },
  { value: 'other',    label: 'Other' },
]

const CHANNEL_BADGE: Record<string, string> = {
  dine_in:  'bg-accent/15 text-accent',
  takeout:  'bg-sky-400/15 text-sky-400',
  delivery: 'bg-warn/15 text-warn',
  other:    'bg-surface-3 text-ink-3',
}

const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'week',  label: '7 days' },
  { value: 'month', label: 'This month' },
  { value: 'all',   label: 'All time' },
] as const

type Period     = typeof PERIODS[number]['value']
type PaidFilter = 'all' | 'paid' | 'unpaid'

interface SaleItem {
  id:        string
  dishId:    string | null
  dishName:  string | null
  qty:       number
  unitPrice: number
  unitCost:  number
}

interface Sale {
  id:           string
  channel:      string
  total:        number
  note:         string | null
  customerName: string | null
  soldBy:       string | null
  soldAt:       Date | string
  isPaid:       boolean
  isOnline:     boolean
  paymentMethod: PaymentMethod | null
  paidWith:     PaymentMethod[]   // every method on the bill, in the order paid
  receiptNo:    number | null
  statutory:    { kind: 'senior' | 'pwd'; idTail: string } | null
  adjusted:     boolean
  items:        SaleItem[]
}

interface DishOption {
  id:           string
  name:         string
  category:     string
  price:        number
  foodCost:     number
  soldOutDate:  string | null
}

interface PendingOrderItem {
  id:       string
  dishName: string | null
  qty:      number
}

interface PendingOrder {
  id:            string
  channel:       string
  total:         number
  note:          string | null
  customerName:  string | null
  customerPhone: string | null
  paymentRef:    string | null
  soldAt:        string
  items:         PendingOrderItem[]
}

interface OrderItem {
  dishId:    string
  dishName:  string
  qty:       number
  unitPrice: number
  unitCost:  number
}

function manilaDateOf(dt: Date | string) {
  return new Date(dt).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
}

function filterByPeriod(rows: Sale[], period: Period): Sale[] {
  if (period === 'all') return rows
  const today      = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
  const weekStart  = new Date(Date.now() - 6 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
  const monthStart = today.slice(0, 7) + '-01'
  return rows.filter(s => {
    const d = manilaDateOf(s.soldAt)
    if (period === 'today') return d === today
    if (period === 'week')  return d >= weekStart
    if (period === 'month') return d >= monthStart
    return true
  })
}

function OnlineOrderCard({
  order,
  onDone,
}: {
  order: PendingOrder
  onDone: () => void
}) {
  const toast = useToast()
  const isOwner = useIsOwner()
  const [busy, setBusy] = useState<'confirm' | 'reject' | null>(null)

  async function handleConfirm() {
    setBusy('confirm')
    const res = await confirmOnlineOrder(order.id)
    if (!res.ok) { setBusy(null); toast(res.error ?? 'Could not confirm', 'error'); return }
    toast('Payment confirmed · sent to kitchen')
    onDone()
  }

  async function handleReject() {
    if (!confirm(`Reject this order from ${order.customerName ?? 'this customer'}? This cannot be undone.`)) return
    setBusy('reject')
    const res = await rejectOnlineOrder(order.id)
    if (!res.ok) { setBusy(null); toast(res.error ?? 'Could not reject', 'error'); return }
    toast('Order rejected', 'info')
    onDone()
  }

  const time = new Date(order.soldAt).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  })

  return (
    <article className="rounded-xl border border-accent/30 bg-accent/[0.04] p-4 space-y-3">
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-ink">{order.customerName ?? 'Customer'}</span>
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${CHANNEL_BADGE[order.channel] ?? 'bg-surface-3 text-ink-3'}`}>
              {CHANNELS.find(c => c.value === order.channel)?.label ?? order.channel}
            </span>
          </div>
          {order.customerPhone && (
            <a href={`tel:${order.customerPhone}`} className="text-xs text-ink-3 tabular hover:text-accent transition-colors">
              {order.customerPhone}
            </a>
          )}
        </div>
        <div className="text-right shrink-0">
          <p className="tabular font-bold text-accent text-base whitespace-nowrap">{formatCurrency(order.total)}</p>
          <p className="text-[11px] tabular text-ink-4 whitespace-nowrap">{time}</p>
        </div>
      </header>

      {/* Items */}
      {order.items.length > 0 && (
        <div className="rounded-lg border border-hair bg-surface/40 px-3 py-2 space-y-1">
          {order.items.map(item => (
            <div key={item.id} className="flex items-center justify-between text-sm">
              <span className="text-ink truncate">
                {item.dishName ?? <span className="text-ink-4 italic">deleted item</span>}
              </span>
              <span className="text-ink-3 tabular shrink-0 ml-3">×{item.qty}</span>
            </div>
          ))}
        </div>
      )}

      {/* GCash ref + note */}
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="text-ink-4 uppercase tracking-wider">GCash ref</span>
        <span className="tabular font-medium text-ink truncate">
          {order.paymentRef ? order.paymentRef : <span className="text-warn">none provided</span>}
        </span>
      </div>
      {order.note && (
        <p className="text-xs text-ink-4">
          <span className="text-ink-3 font-medium">Note:</span> {order.note}
        </p>
      )}

      {/* Actions */}
      <div className="flex gap-2 pt-0.5">
        <button
          type="button"
          onClick={handleConfirm}
          disabled={busy !== null}
          className="flex-1 py-2 btn-primary rounded-lg text-xs font-semibold disabled:opacity-50"
        >
          {busy === 'confirm' ? 'Confirming…' : 'Confirm payment'}
        </button>
        {isOwner && <button
          type="button"
          onClick={handleReject}
          disabled={busy !== null}
          className="flex-1 py-2 rounded-lg text-xs font-medium border border-hair text-ink-4 hover:border-danger hover:text-danger transition-colors active:scale-[0.97] disabled:opacity-50"
        >
          {busy === 'reject' ? 'Rejecting…' : 'Reject'}
        </button>}
      </div>
    </article>
  )
}

export default function SalesClient({
  sales,
  dishes,
  pendingOrders,
  period: serverPeriod,
  shown,
  hasMore,
  pageSize,
  periodTotals,
  openTabs,
  hasAnySales,
}: {
  sales: Sale[]
  dishes: DishOption[]
  pendingOrders: PendingOrder[]
  period: Period
  shown: number
  hasMore: boolean
  pageSize: number
  periodTotals: { channel: string; isPaid: boolean; count: number; total: number }[]
  openTabs: { count: number; total: number }
  hasAnySales: boolean
}) {
  const isOwner = useIsOwner()
  const toast = useToast()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [open, setOpen]       = useState(() => searchParams.get('log') === '1')
  const [loading, setLoading] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [reprint, setReprint] = useState<ReprintData | null>(null)
  const [reprintingId, setReprintingId] = useState<string | null>(null)

  async function openReprint(id: string) {
    setReprintingId(id)
    try {
      const r = await getReprint(id)
      if (r.error || !r.data) toast(r.error ?? 'Couldn\u2019t load that receipt.', 'error')
      else setReprint(r.data)
    } catch {
      toast('Couldn\u2019t load that receipt. Check your connection.', 'error')
    } finally {
      setReprintingId(null)
    }
  }
  const [, startTransition]   = useTransition()

  const [error, setError]             = useState('')
  const [mode, setMode]               = useState<'items' | 'manual'>('items')
  const [channel, setChannel]         = useState('dine_in')
  const [note, setNote]               = useState('')
  const [manualTotal, setManualTotal] = useState('')
  const [order, setOrder]             = useState<OrderItem[]>([])
  const [newSaleUnpaid, setNewSaleUnpaid] = useState(false)
  const [payMethod, setPayMethod]     = useState<PaymentMethod>('cash')
  // The unpaid row whose "Mark paid" is asking how it was paid.
  const [payingId, setPayingId]       = useState<string | null>(null)
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('cash')
  const [methodOverride, setMethodOverride] = useState<Record<string, PaymentMethod | null>>({})
  // The sale being corrected, or null when the modal logs a new one.
  const [editing, setEditing]         = useState<Sale | null>(null)
  const editHasDeletedDish = !!editing && editing.items.some(i => !i.dishId)
  // Items stay as logged when a dish is gone or the POS added a discount or
  // service charge: re-adding the items would drop those from the total.
  const editKeepsItems = editHasDeletedDish || !!editing?.adjusted
  const editTotalLocked = !!editing?.statutory
  // The server loads only the chosen period. The chip switches at once while
  // the new period loads, then the server's answer takes over.
  const [period, setOptimisticPeriod] = useOptimistic<Period>(serverPeriod)
  const [loadingList, startListTransition] = useTransition()

  function goTo(nextPeriod: Period, nextShown?: number) {
    const params = new URLSearchParams({ period: nextPeriod })
    if (nextShown && nextShown > pageSize) params.set('show', String(nextShown))
    startListTransition(() => {
      setOptimisticPeriod(nextPeriod)
      router.replace(`/sales?${params.toString()}`, { scroll: false })
    })
  }

  function choosePeriod(nextPeriod: Period) {
    try { localStorage.setItem('tenda-sales-period', nextPeriod) } catch {}
    goTo(nextPeriod)
  }

  // Coming to /sales without a period in the link opens the one picked last time.
  useEffect(() => {
    if (searchParams.get('period')) return
    try {
      const saved = localStorage.getItem('tenda-sales-period') as Period | null
      if (saved && saved !== serverPeriod && PERIODS.some(p => p.value === saved)) goTo(saved)
    } catch {}
    // Runs once on arrival; later changes come from the chips.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [chanFilter, setChanFilter] = useState<string>('all')
  const [paidFilter, setPaidFilter] = useState<PaidFilter>('all')

  // Optimistic paid toggles: { saleId → true|false } overrides server state
  // until the server action finishes + revalidation drops the override.
  const [paidOverride, setPaidOverride] = useState<Record<string, boolean>>({})

  const orderTotal = order.reduce((s, i) => s + i.qty * i.unitPrice, 0)
  const categories = [...new Set(dishes.map(d => d.category))].sort()
  const byCategory = Object.fromEntries(
    categories.map(cat => [cat, dishes.filter(d => d.category === cat)])
  )

  function addItem(dish: DishOption) {
    setOrder(prev => {
      const existing = prev.find(i => i.dishId === dish.id)
      if (existing) return prev.map(i => i.dishId === dish.id ? { ...i, qty: i.qty + 1 } : i)
      return [...prev, { dishId: dish.id, dishName: dish.name, qty: 1, unitPrice: dish.price, unitCost: dish.foodCost }]
    })
  }

  function changeQty(dishId: string, delta: number) {
    setOrder(prev =>
      prev.map(i => i.dishId === dishId ? { ...i, qty: i.qty + delta } : i).filter(i => i.qty > 0)
    )
  }

  function resetModal() {
    setMode('items'); setChannel('dine_in'); setNote('')
    setManualTotal(''); setOrder([]); setError(''); setNewSaleUnpaid(false)
    setPayMethod('cash'); setEditing(null)
  }

  function openEdit(sale: Sale) {
    const deletedDish = sale.items.some(i => !i.dishId) || sale.adjusted
    setEditing(sale)
    setChannel(sale.channel)
    setNote(sale.note ?? '')
    setNewSaleUnpaid(!sale.isPaid)
    setPayMethod(sale.paymentMethod ?? 'cash')
    setError('')
    if (sale.items.length > 0 && !deletedDish) {
      setMode('items')
      setOrder(sale.items.map(i => ({
        dishId:    i.dishId as string,
        dishName:  i.dishName ?? 'Item',
        qty:       i.qty,
        unitPrice: i.unitPrice,
        unitCost:  i.unitCost,
      })))
      setManualTotal('')
    } else {
      setMode('manual')
      setOrder([])
      setManualTotal((sale.total / 100).toFixed(2))
    }
    setOpen(true)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const total = mode === 'items' ? orderTotal : parseCents(manualTotal)
    if (!total || total <= 0) { setError('Add items or enter a valid total.'); return }
    setLoading(true); setError('')
    const payload = {
      channel: channel as 'dine_in' | 'takeout' | 'delivery' | 'other',
      total,
      note,
      items: mode === 'items' ? order : [],
      isPaid: !newSaleUnpaid,
      // On an edit, send the method only when it changed or was never
      // recorded, so an untouched old sale keeps the payment it had.
      paymentMethod: newSaleUnpaid ? undefined
        : editing && editing.isPaid && editing.paymentMethod === payMethod ? undefined
        : payMethod,
    }
    const wasEdit = !!editing
    const result = editing
      ? await updateSale(editing.id, { ...payload, keepItems: editKeepsItems })
      : await logSale(payload)
    if (result?.error) { setError(result.error); setLoading(false); return }
    setOpen(false); resetModal(); setLoading(false)
    if (wasEdit) { toast('Sale updated'); return }
    toast(newSaleUnpaid ? 'Sale logged · marked unpaid' : 'Sale logged')
  }

  function handleSettleAll() {
    // Settle all marks every open counter tab paid, from any date, so the
    // count and amount come from the server's total, not just this page.
    const unpaidIds = sales.filter(s => !s.isOnline && !(paidOverride[s.id] ?? s.isPaid)).map(s => s.id)
    if (openTabs.count === 0) return
    if (!confirm(`Mark ${openTabs.count} unpaid sale${openTabs.count === 1 ? '' : 's'} as paid (${formatCurrency(unpaidTotal)})?`)) return
    // Optimistic: flip every unpaid override to true
    setPaidOverride(prev => {
      const next = { ...prev }
      for (const id of unpaidIds) next[id] = true
      return next
    })
    startTransition(() => {
      settleAllUnpaid(settleMethod).then(({ settled }) => {
        toast(`Settled ${settled} sale${settled === 1 ? '' : 's'}`)
      }).catch(() => {
        // Roll back overrides
        setPaidOverride(prev => {
          const next = { ...prev }
          for (const id of unpaidIds) delete next[id]
          return next
        })
        toast('Settle all failed', 'error')
      })
    })
  }

  function handleTogglePaid(saleId: string, currentPaid: boolean, method?: PaymentMethod) {
    const nextPaid = !currentPaid
    setPayingId(null)
    setPaidOverride(prev => ({ ...prev, [saleId]: nextPaid }))
    setMethodOverride(prev => ({ ...prev, [saleId]: nextPaid ? (method ?? 'cash') : null }))
    startTransition(() => {
      toggleSalePaid(saleId, method).then((res) => {
        if (res?.error) throw new Error(res.error)
        toast(nextPaid ? `Marked paid${method ? ` · ${PAYMENT_LABEL[method]}` : ''}` : 'Marked unpaid', 'info')
      }).catch((e: unknown) => {
        const drop = <T,>(prev: Record<string, T>) => {
          const next = { ...prev }
          delete next[saleId]
          return next
        }
        setPaidOverride(drop)
        setMethodOverride(drop)
        toast(e instanceof Error && e.message ? e.message : 'Failed to update', 'error')
      })
    })
  }

  const byPeriod  = filterByPeriod(sales, period)
  const byChan    = chanFilter === 'all' ? byPeriod : byPeriod.filter(s => s.channel === chanFilter)
  const displayed = paidFilter === 'all'
    ? byChan
    : byChan.filter(s => {
        const paid = paidOverride[s.id] ?? s.isPaid
        return paidFilter === 'paid' ? paid : !paid
      })
  // When the whole period is loaded, totals come from the rows (so paid
  // toggles show at once). When only the newest are loaded, they come from
  // the server's totals for the full period.
  const matchingTotals = periodTotals.filter(t =>
    (chanFilter === 'all' || t.channel === chanFilter) &&
    (paidFilter === 'all' || (paidFilter === 'paid' ? t.isPaid : !t.isPaid)))
  const periodTotal = hasMore
    ? matchingTotals.reduce((s, t) => s + t.total, 0)
    : displayed.reduce((s, r) => s + r.total, 0)
  const entryCount = hasMore
    ? matchingTotals.reduce((s, t) => s + t.count, 0)
    : displayed.length
  const unpaidTotal = openTabs.total
  const periodLabel = PERIODS.find(p => p.value === period)?.label ?? 'All time'
  const thisMonth   = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }).slice(0, 7)

  return (
    <>
      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="px-6 py-5 flex items-center justify-between border-b border-hair shrink-0 flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-accent-dim flex items-center justify-center shrink-0 text-accent">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M2 12L5.5 7.5 8 10l3.5-5 3 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              <rect x="1" y="4" width="14" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3"/>
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-semibold text-ink tracking-tight">Sales</h1>
              {pendingOrders.length > 0 && (
                <a
                  href="#online-orders"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent/15 border border-accent/30 text-accent text-xs font-semibold animate-pulse"
                  title="New online orders awaiting confirmation"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                  {pendingOrders.length} new {pendingOrders.length === 1 ? 'order' : 'orders'}
                </a>
              )}
            </div>
            <p className="text-sm text-ink-4 mt-0.5">
              <span className="tabular">{entryCount}</span> {entryCount === 1 ? 'entry' : 'entries'}
              <span className="mx-1.5 text-hair-2">·</span>
              {periodLabel}: <span className="tabular text-accent font-medium">{formatCurrency(periodTotal)}</span>
              {unpaidTotal > 0 && (
                <>
                  <span className="mx-1.5 text-hair-2">·</span>
                  <span className="text-warn font-medium">{formatCurrency(unpaidTotal)} unpaid</span>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {unpaidTotal > 0 && (
            <div className="flex items-center rounded-lg border border-warn/40 bg-warn/10 overflow-hidden">
            <select
              value={settleMethod}
              onChange={e => setSettleMethod(e.target.value as PaymentMethod)}
              aria-label="Settle all as"
              className="bg-transparent text-xs font-medium text-warn pl-2.5 pr-1 py-2 border-r border-warn/30 focus:outline-none cursor-pointer"
            >
              {PAY_CHOICES.slice(0, 4).map(m => <option key={m} value={m}>{PAYMENT_LABEL[m]}</option>)}
            </select>
            <button
              onClick={() => handleSettleAll()}
              className="px-3 py-2 text-warn hover:bg-warn/15 text-xs font-semibold transition-colors active:scale-[0.97] flex items-center gap-1.5"
              title="Mark every unpaid sale as paid"
            >
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
                <path d="M2 6.5l3 3 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              Settle all ({formatCurrency(unpaidTotal)})
            </button>
            </div>
          )}
          {isOwner && <ExportMenu defaultMonth={thisMonth} />}
          <button onClick={() => { resetModal(); setOpen(true) }} className="px-4 py-2 btn-primary rounded-lg">
            + Log sale
          </button>
        </div>
      </div>

      {/* ── Period + Channel + Paid filters ─────────────────────────────────── */}
      <div className="px-6 py-2.5 border-b border-hair flex items-center gap-1.5 flex-wrap shrink-0">
        {PERIODS.map(p => (
          <button
            key={p.value}
            onClick={() => choosePeriod(p.value)}
            aria-pressed={period === p.value}
            className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors active:scale-[0.97] ${
              period === p.value
                ? 'bg-ink border-ink text-canvas shadow-sm'
                : 'bg-surface border-hair text-ink-3 hover:text-ink hover:border-ink-4/50'
            }`}
          >
            {p.label}
          </button>
        ))}
        <span className="w-px h-4 bg-hair mx-0.5 shrink-0" />
        <button
          onClick={() => setChanFilter('all')}
          className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors active:scale-[0.97] ${
            chanFilter === 'all'
              ? 'bg-ink border-ink text-canvas shadow-sm'
              : 'bg-surface border-hair text-ink-3 hover:text-ink hover:border-ink-4/50'
          }`}
        >
          All channels
        </button>
        {CHANNELS.map(c => (
          <button
            key={c.value}
            onClick={() => setChanFilter(c.value)}
            className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors active:scale-[0.97] ${
              chanFilter === c.value
                ? 'bg-ink border-ink text-canvas shadow-sm'
                : 'bg-surface border-hair text-ink-3 hover:text-ink hover:border-ink-4/50'
            }`}
          >
            {c.label}
          </button>
        ))}
        <span className="w-px h-4 bg-hair mx-0.5 shrink-0" />
        {(['all','paid','unpaid'] as const).map(pf => (
          <button
            key={pf}
            onClick={() => setPaidFilter(pf)}
            className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors active:scale-[0.97] ${
              paidFilter === pf
                ? (pf === 'unpaid' ? 'bg-warn border-warn text-canvas shadow-sm' : 'bg-ink border-ink text-canvas shadow-sm')
                : 'bg-surface border-hair text-ink-3 hover:text-ink hover:border-ink-4/50'
            }`}
          >
            {pf === 'all' ? 'All payment' : pf[0].toUpperCase() + pf.slice(1)}
          </button>
        ))}
      </div>

      {/* ── Sales list (cards with inline items) ────────────────────────────── */}
      <div className="flex-1 overflow-y-auto min-h-0">

        {/* New online orders awaiting GCash confirmation */}
        {pendingOrders.length > 0 && (
          <section id="online-orders" className="px-6 py-5 border-b border-hair bg-accent/[0.02]">
            <div className="flex items-center gap-2.5 mb-4">
              <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
              <h2 className="text-sm font-semibold text-ink tracking-tight">New Online Orders</h2>
              <span className="text-xs text-ink-4 tabular">({pendingOrders.length})</span>
              <span className="flex-1" />
              <span className="text-[11px] text-ink-4">Verify the GCash payment, then confirm.</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {pendingOrders.map(order => (
                <OnlineOrderCard key={order.id} order={order} onDone={() => router.refresh()} />
              ))}
            </div>
          </section>
        )}

        {displayed.length === 0 ? (
          !hasAnySales ? (
            <EmptyState
              icon={<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><path d="M3 19L9 11l5 5 8-10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>}
              title="No sales yet"
              body="Log your first sale via the POS or enter a total manually here."
              action={{ label: '+ Log a sale', onClick: () => { resetModal(); setOpen(true) } }}
              secondaryAction={{ label: 'Go to POS', href: '/pos' }}
            />
          ) : (
            <EmptyState
              compact
              icon={<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M2 15L7 8l4 4 6-8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
              title="No sales match these filters"
              body="Try a wider date range, different channel, or change payment filter."
            />
          )
        ) : (
          <div className={`divide-y divide-hair transition-opacity ${loadingList ? 'opacity-60' : ''}`}>
            {displayed.map(sale => {
              const paid = paidOverride[sale.id] ?? sale.isPaid
              const method = sale.id in methodOverride ? methodOverride[sale.id] : sale.paymentMethod
              return (
                <article key={sale.id} className={`px-6 py-4 transition-colors hover:bg-surface-2/40 ${!paid ? 'bg-warn/[0.03]' : ''}`}>
                  {/* Header row */}
                  <header className="flex items-center gap-3 flex-wrap">
                    <span className="text-base font-bold text-ink tabular whitespace-nowrap">
                      {new Date(sale.soldAt).toLocaleString('en-PH', {
                        timeZone: 'Asia/Manila', month: 'short', day: 'numeric',
                        hour: '2-digit', minute: '2-digit',
                      })}
                    </span>
                    {sale.receiptNo && (
                      <span className="font-mono text-[11px] text-ink-4 tabular" title="Receipt number">No. {formatReceiptNo(sale.receiptNo)}</span>
                    )}
                    {sale.customerName && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-accent/10 text-accent border border-accent/20">
                        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                          <circle cx="5" cy="3.2" r="1.8" stroke="currentColor" strokeWidth="1.2"/>
                          <path d="M1.5 9c.5-1.6 2-2.5 3.5-2.5S8 7.4 8.5 9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
                        </svg>
                        {sale.customerName}
                      </span>
                    )}
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${CHANNEL_BADGE[sale.channel] ?? 'bg-surface-3 text-ink-3'}`}>
                      {CHANNELS.find(c => c.value === sale.channel)?.label ?? sale.channel}
                    </span>
                    {sale.statutory && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-surface-2 text-ink-2 border border-hair" title="20% discount with VAT exemption">
                        {sale.statutory.kind === 'senior' ? 'Senior' : 'PWD'}
                        {sale.statutory.idTail && <span className="font-mono font-medium text-ink-4">{sale.statutory.idTail}</span>}
                      </span>
                    )}
                    {sale.soldBy && (
                      <span className="text-xs text-ink-4">by {sale.soldBy}</span>
                    )}

                    {/* Paid status. Tapping a paid pill marks it unpaid; an
                        unpaid sale asks how it was paid before it's marked. */}
                    <button
                      type="button"
                      onClick={() => paid ? handleTogglePaid(sale.id, true) : setPayingId(payingId === sale.id ? null : sale.id)}
                      title={paid ? 'Tap to mark as unpaid' : 'Tap to mark as paid'}
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border transition-colors ${
                        paid
                          ? 'bg-success/15 text-success border-success/30 hover:bg-success/25'
                          : 'bg-warn/15 text-warn border-warn/30 hover:bg-warn/25'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${paid ? 'bg-success' : 'bg-warn animate-pulse'}`} />
                      {paid ? 'Paid' : 'Unpaid'}
                      {paid && method && (
                        <span className="font-medium opacity-80">
                          · {!(sale.id in methodOverride) && sale.paidWith.length > 1
                            ? sale.paidWith.map(m => PAYMENT_LABEL[m]).join(' + ')
                            : PAYMENT_LABEL[method]}
                        </span>
                      )}
                    </button>
                    {!paid && payingId !== sale.id && (
                      <button
                        type="button"
                        onClick={() => setPayingId(sale.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-accent text-canvas hover:bg-accent-2 transition-colors"
                      >
                        <svg width="11" height="11" viewBox="0 0 13 13" fill="none" aria-hidden="true">
                          <path d="M2 6.5l3 3 6-6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                        Mark paid
                      </button>
                    )}
                    {!paid && payingId === sale.id && (
                      <span role="group" aria-label="Paid by" className="inline-flex items-center gap-1 p-0.5 rounded-full bg-surface-2 border border-hair">
                        <span className="pl-2 pr-0.5 text-[11px] text-ink-4">Paid by</span>
                        {PAY_CHOICES.slice(0, 4).map(m => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => handleTogglePaid(sale.id, false, m)}
                            className="px-2.5 py-0.5 rounded-full text-xs font-semibold text-ink-2 bg-canvas border border-hair hover:border-accent/50 hover:text-accent transition-colors active:scale-[0.97]"
                          >
                            {PAYMENT_LABEL[m]}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setPayingId(null)}
                          className="px-1.5 text-ink-4 hover:text-ink"
                          aria-label="Cancel"
                        >
                          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
                        </button>
                      </span>
                    )}

                    <div className="flex-1 min-w-0" />

                    <span className="tabular font-semibold text-accent text-base whitespace-nowrap">
                      {formatCurrency(sale.total)}
                    </span>

                    {!(sale.isOnline && !paid) && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); openReprint(sale.id) }}
                        disabled={reprintingId === sale.id}
                        className="transition-colors p-1 rounded-md text-ink-4 hover:text-ink hover:bg-surface-2 disabled:opacity-50"
                        aria-label="Reprint receipt"
                        title="Reprint receipt"
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                          <path d="M4 5V1.5h6V5M4 10.5H2.5a1 1 0 01-1-1V6a1 1 0 011-1h9a1 1 0 011 1v3.5a1 1 0 01-1 1H10" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                          <path d="M4 8.5h6v4H4z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                        </svg>
                      </button>
                    )}
                    {isOwner && !sale.isOnline && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); openEdit(sale) }}
                        className="transition-colors p-1 rounded-md text-ink-4 hover:text-ink hover:bg-surface-2"
                        aria-label="Edit sale"
                        title="Edit sale"
                      >
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                          <path d="M9.5 2.5l2 2L5 11H3V9l6.5-6.5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                        </svg>
                      </button>
                    )}
                    {isOwner && (
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDelete(sale.id) }}
                      className={`transition-colors p-1 rounded text-xs font-semibold ${
                        pendingDelete === sale.id
                          ? 'text-danger'
                          : 'text-ink-4 hover:text-danger'
                      }`}
                      aria-label="Delete sale"
                    >
                      {pendingDelete === sale.id ? 'Confirm?' : (
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                          <path d="M2 3.5h10M5.5 3.5V2.5a.5.5 0 01.5-.5h2a.5.5 0 01.5.5v1M5.5 6v4M8.5 6v4M3 3.5l.7 7.2A1 1 0 004.7 12h4.6a1 1 0 001-.9L11 3.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      )}
                    </button>
                    )}
                  </header>

                  {/* Items breakdown — inline, no click required */}
                  {sale.items.length > 0 ? (
                    <div className="mt-3 rounded-lg border border-hair overflow-hidden bg-surface/40">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="bg-surface-2/50">
                            <th className="px-3 py-1.5 text-left text-[10px] font-semibold text-ink-4 uppercase tracking-wider">Item</th>
                            <th className="px-3 py-1.5 text-center text-[10px] font-semibold text-ink-4 uppercase tracking-wider w-14">Qty</th>
                            <th className="px-3 py-1.5 text-right text-[10px] font-semibold text-ink-4 uppercase tracking-wider w-24">Price</th>
                            <th className="px-3 py-1.5 text-right text-[10px] font-semibold text-ink-4 uppercase tracking-wider w-28">Subtotal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-hair">
                          {sale.items.map(item => (
                            <tr key={item.id}>
                              <td className="px-3 py-1.5 text-ink">
                                {item.dishName ?? <span className="text-ink-4 italic">deleted item</span>}
                              </td>
                              <td className="px-3 py-1.5 text-center tabular text-ink-3">{item.qty}</td>
                              <td className="px-3 py-1.5 text-right tabular text-ink-3">{formatCurrency(item.unitPrice)}</td>
                              <td className="px-3 py-1.5 text-right tabular font-medium text-ink">{formatCurrency(item.qty * item.unitPrice)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-ink-4 italic">Manual total · no item breakdown</p>
                  )}

                  {sale.note && (
                    <p className="mt-2 text-xs text-ink-4">
                      <span className="text-ink-3 font-medium">Note:</span> {sale.note}
                    </p>
                  )}
                </article>
              )
            })}
            {/* Period total footer */}
            <div className="px-6 py-3 bg-surface-2/40 flex items-center justify-between text-xs">
              <span className="text-ink-4 font-medium">
                {periodLabel} · {entryCount} {entryCount === 1 ? 'entry' : 'entries'}
                {hasMore && <> · showing the newest {sales.length}</>}
              </span>
              <span className="tabular font-semibold text-ink">{formatCurrency(periodTotal)}</span>
            </div>
            {hasMore && (
              <div className="px-6 py-4 flex justify-center">
                <button
                  onClick={() => goTo(period, shown + pageSize)}
                  disabled={loadingList}
                  className="btn-secondary px-4 py-2 text-xs font-medium disabled:opacity-60"
                >
                  {loadingList ? 'Loading…' : `Show ${pageSize} older sales`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Log Sale Modal ──────────────────────────────────────────────────── */}
      <Modal
        open={open}
        onClose={() => { setOpen(false); resetModal() }}
        title={editing ? 'Edit sale' : 'Log sale'}
        icon={
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <rect x="1" y="4" width="12" height="9" rx="1" stroke="currentColor" strokeWidth="1.3"/>
            <path d="M4 4V3a3 3 0 016 0v1M5 9h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
          </svg>
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">

          {editing?.statutory ? (
            <p className="text-xs text-ink-3 rounded-lg bg-surface-2 border border-hair px-3 py-2">
              This sale has a {editing.statutory.kind === 'senior' ? 'senior citizen' : 'PWD'} discount, so its items and amount stay as rung up. You can change the channel, note and paid status. To change the amount, delete it and ring it up again on the POS.
            </p>
          ) : editKeepsItems ? (
            <p className="text-xs text-ink-4 rounded-lg bg-surface-2 border border-hair px-3 py-2">
              {editHasDeletedDish
                ? 'A dish on this sale was removed from the menu, so its items stay as logged.'
                : 'This sale had a discount or service charge on the POS, so its items stay as rung up. Changing the total removes that breakdown.'}
              {' '}You can change the total, channel, note and paid status.
            </p>
          ) : (
          <div className="flex rounded-lg overflow-hidden border border-hair bg-surface-2 p-0.5 gap-0.5">
            <button
              type="button"
              onClick={() => { setMode('items'); setError('') }}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-all active:scale-[0.97] ${mode === 'items' ? 'bg-surface text-ink shadow-sm ring-1 ring-hair' : 'text-ink-3 hover:text-ink'}`}
            >
              Add items
            </button>
            <button
              type="button"
              onClick={() => { setMode('manual'); setError('') }}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-all active:scale-[0.97] ${mode === 'manual' ? 'bg-surface text-ink shadow-sm ring-1 ring-hair' : 'text-ink-3 hover:text-ink'}`}
            >
              Enter total
            </button>
          </div>
          )}
          {editing && !editKeepsItems && mode === 'manual' && editing.items.length > 0 && (
            <p className="text-xs text-ink-4">Saving a total in place of items removes the item list and puts its stock back.</p>
          )}

          {mode === 'items' ? (
            <>
              {dishes.length === 0 ? (
                <div className="text-center py-6 text-sm text-ink-4">
                  No menu items yet —{' '}
                  <a href="/menu" className="text-accent hover:underline">add dishes in Menu</a>
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto -mx-1 px-1 space-y-3">
                  {categories.map(cat => (
                    <div key={cat}>
                      {categories.length > 1 && (
                        <p className="text-[10px] font-semibold text-ink-4 uppercase tracking-widest mb-1 px-1">{cat}</p>
                      )}
                      <div className="space-y-0.5">
                        {byCategory[cat].map(dish => {
                          const inOrder = order.find(i => i.dishId === dish.id)
                          return (
                            <div key={dish.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 transition-colors">
                              <span className="flex-1 text-sm text-ink truncate">{dish.name}</span>
                              <span className="text-xs tabular text-ink-3">{formatCurrency(dish.price)}</span>
                              {inOrder ? (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button type="button" onClick={() => changeQty(dish.id, -1)}
                                    className="w-6 h-6 rounded flex items-center justify-center bg-surface-3 hover:bg-danger/20 text-ink hover:text-danger text-sm transition-colors active:scale-[0.9]">
                                    −
                                  </button>
                                  <span className="w-5 text-center text-sm font-medium tabular text-ink">{inOrder.qty}</span>
                                  <button type="button" onClick={() => changeQty(dish.id, 1)}
                                    className="w-6 h-6 rounded flex items-center justify-center bg-surface-3 hover:bg-accent/20 text-ink hover:text-accent text-sm transition-colors active:scale-[0.9]">
                                    +
                                  </button>
                                </div>
                              ) : (
                                <button type="button" onClick={() => addItem(dish)}
                                  className="shrink-0 w-6 h-6 rounded flex items-center justify-center bg-accent/10 text-accent hover:bg-accent/20 text-sm font-bold transition-colors active:scale-[0.9]">
                                  +
                                </button>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {order.length > 0 && (
                <div className="rounded-lg border border-hair overflow-hidden">
                  {order.map(item => (
                    <div key={item.dishId} className="flex items-center gap-3 px-3 py-2 border-b border-hair last:border-0">
                      <span className="flex-1 text-sm text-ink truncate">{item.dishName}</span>
                      <span className="text-xs text-ink-4 tabular">×{item.qty}</span>
                      <span className="text-sm tabular font-medium text-accent">{formatCurrency(item.qty * item.unitPrice)}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between px-3 py-2 bg-surface-2">
                    <span className="text-xs font-semibold text-ink-3 uppercase tracking-wider">Total</span>
                    <span className="tabular font-bold text-accent text-base">{formatCurrency(orderTotal)}</span>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-3 uppercase tracking-wider">Total (₱)</label>
              <input
                type="number" min="0" step="0.01" required={mode === 'manual'}
                value={manualTotal} onChange={e => setManualTotal(e.target.value)}
                disabled={editTotalLocked}
                className="w-full px-3 py-2.5 rounded-lg bg-canvas border border-hair text-ink text-sm tabular disabled:opacity-60"
                placeholder="0.00"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-3 uppercase tracking-wider">Channel</label>
              <select value={channel} onChange={e => setChannel(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-canvas border border-hair text-ink text-sm">
                {CHANNELS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-3 uppercase tracking-wider">
                Note <span className="text-ink-4 normal-case font-normal">(opt)</span>
              </label>
              <input type="text" value={note} onChange={e => setNote(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-canvas border border-hair text-ink text-sm"
                placeholder="special order…" />
            </div>
          </div>

          {/* Unpaid toggle for open tabs / utang / pending GCash */}
          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={newSaleUnpaid}
              onChange={e => setNewSaleUnpaid(e.target.checked)}
              className="w-4 h-4 rounded border-hair bg-canvas text-warn focus:ring-warn/30 cursor-pointer"
            />
            <span className="text-sm text-ink-3">
              Mark as <span className="text-warn font-medium">unpaid</span> <span className="text-ink-4">(open tab / utang / pending GCash)</span>
            </span>
          </label>

          {!newSaleUnpaid && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-ink-3 uppercase tracking-wider">Paid by</p>
              <div role="radiogroup" aria-label="Paid by" className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-surface-2 border border-hair">
                {PAY_CHOICES.map(m => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={payMethod === m}
                    onClick={() => setPayMethod(m)}
                    className={`py-1.5 rounded-lg text-xs font-semibold transition-all active:scale-[0.97] ${payMethod === m ? 'bg-canvas text-ink shadow-sm border border-hair' : 'text-ink-3 hover:text-ink'}`}
                  >
                    {PAYMENT_LABEL[m]}
                  </button>
                ))}
              </div>
              {editing && editing.isPaid && editing.paidWith.length > 1 && (
                <p className="text-[11px] text-ink-4">
                  {payMethod === editing.paymentMethod
                    ? `Paid with ${editing.paidWith.map(m => PAYMENT_LABEL[m]).join(' + ')}. The split stays as it is.`
                    : `This replaces the ${editing.paidWith.map(m => PAYMENT_LABEL[m]).join(' + ')} split with ${PAYMENT_LABEL[payMethod]} for the whole bill.`}
                </p>
              )}
            </div>
          )}

          {error && <p className="text-sm text-danger">{error}</p>}

          <button
            type="submit"
            disabled={loading || (mode === 'items' && order.length === 0 && dishes.length > 0)}
            className="w-full py-2.5 btn-primary rounded-lg"
          >
            {loading ? 'Saving…' : `${editing ? 'Save changes' : 'Save sale'}${mode === 'items' && orderTotal > 0 ? ` · ${formatCurrency(orderTotal)}` : ''}`}
          </button>
        </form>
      </Modal>

      {/* ── Reprint Modal ───────────────────────────────────────────────────── */}
      <Modal
        open={!!reprint}
        onClose={() => setReprint(null)}
        title="Reprint receipt"
        icon={
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M4 5V1.5h6V5M4 10.5H2.5a1 1 0 01-1-1V6a1 1 0 011-1h9a1 1 0 011 1v3.5a1 1 0 01-1 1H10" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
            <path d="M4 8.5h6v4H4z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
          </svg>
        }
      >
        {reprint && (
          <>
            <ReceiptSlip
              data={{
                receiptNo:    reprint.receiptNo,
                soldAt:       new Date(reprint.soldAt),
                channelLabel: CHANNELS.find(c => c.value === reprint.channel)?.label ?? reprint.channel,
                note:         reprint.note ?? undefined,
                customerName: reprint.customerName ?? undefined,
                items:        reprint.items,
                bill:         reprint.bill,
                total:        reprint.total,
                payments:     reprint.payments,
                reprintedAt:  new Date(reprint.reprintedAt),
              }}
              venueName={reprint.venueName}
              vatRegistered={reprint.vatRegistered}
              profile={reprint.profile}
            />
            <p className="text-xs text-ink-4 mt-3">This copy is marked as a reprint, and the reprint is noted in the activity log.</p>
            <div className="flex gap-2 pt-4 mt-1">
              <button onClick={() => setReprint(null)} className="flex-1 py-2 btn-secondary rounded-lg text-sm">
                Close
              </button>
              <button
                onClick={() => window.print()}
                className="flex-1 py-2 btn-primary rounded-lg text-sm flex items-center justify-center gap-2"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M3.5 5V2h7v3M3.5 10.5H2A.5.5 0 011.5 10V5.5A.5.5 0 012 5h10a.5.5 0 01.5.5V10a.5.5 0 01-.5.5h-1.5M3.5 8.5h7V12h-7V8.5z" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                Print
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  )

  async function handleDelete(id: string) {
    if (pendingDelete !== id) {
      setPendingDelete(id)
      setTimeout(() => setPendingDelete(prev => prev === id ? null : prev), 3000)
      return
    }
    setPendingDelete(null)
    await deleteSale(id)
    toast('Sale deleted', 'info')
  }
}
