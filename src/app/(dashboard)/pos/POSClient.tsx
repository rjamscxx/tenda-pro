'use client'

import { useState } from 'react'
import { quickCashAmounts, changeDue, pesosToCents } from '@/lib/cash'
import { PAYMENT_LABEL, MAX_SPLIT, type PaymentMethod, type PaymentPart } from '@/lib/payments'
import type { BusinessProfile } from '@/lib/receipts'
import { computeBill, MAX_DINERS, type DiscountInput } from '@/lib/discounts'
import ReceiptSlip, { type SlipData } from '@/components/receipt/ReceiptSlip'
import { useRouter } from 'next/navigation'
import Modal from '@/components/ui/Modal'
import { logSale } from '../sales/actions'
import { formatMoney as formatCurrency } from '@/lib/utils'
import { useToast } from '@/components/ui/Toast'
import { toggleSoldOut } from '../menu/dishActions'

const CHANNELS = [
  { value: 'dine_in',  label: 'Dine-in' },
  { value: 'takeout',  label: 'Takeout' },
  { value: 'delivery', label: 'Delivery' },
  { value: 'other',    label: 'Other' },
]

interface DishOption {
  id: string
  name: string
  category: string
  price: number
  foodCost: number
  soldOutDate: string | null
}

interface OrderItem {
  dishId: string
  dishName: string
  qty: number
  unitPrice: number
  unitCost: number
}

interface ReceiptData {
  slip: SlipData
  items: OrderItem[]
}

type DiscountMode = '%' | '₱' | 'senior' | 'pwd'

interface SplitRow { method: PaymentMethod; val: string }

const POS_METHODS: PaymentMethod[] = ['cash', 'gcash', 'maya', 'card']

const SPLIT_START: SplitRow[] = [{ method: 'cash', val: '' }, { method: 'gcash', val: '' }]

export default function POSClient({
  dishes,
  venueName,
  vatRegistered,
  profile,
  statutoryReady,
}: {
  dishes: DishOption[]
  venueName: string
  vatRegistered: boolean
  profile: BusinessProfile | null
  /** False until the database update that keeps senior and PWD ID records. */
  statutoryReady: boolean
}) {
  const toast = useToast()
  const router = useRouter()

  const [channel, setChannel]   = useState('dine_in')
  const [dishSearch, setDishSearch] = useState('')
  const [note, setNote]         = useState('')
  const [order, setOrder]       = useState<OrderItem[]>([])
  const [category, setCategory] = useState<string>('')
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState('')
  const [receipt, setReceipt]   = useState<ReceiptData | null>(null)
  const [mobileCartOpen, setMobileCartOpen] = useState(false)

  const [discountType, setDiscountType] = useState<DiscountMode>('%')
  const [holderName, setHolderName] = useState('')
  const [holderId, setHolderId] = useState('')
  const [qualifiedVal, setQualifiedVal] = useState('1')
  const [dinersVal, setDinersVal] = useState('1')
  const [discountVal, setDiscountVal]   = useState('')
  const [serviceChargeVal, setServiceChargeVal] = useState('')
  const [tableNum, setTableNum] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [cashVal, setCashVal] = useState('')
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash')
  const [split, setSplit] = useState(false)
  const [splitRows, setSplitRows] = useState<SplitRow[]>(SPLIT_START)

  const ALL_CATEGORIES = '__all__'
  const categories  = [...new Set(dishes.map(d => d.category))].sort()
  const byCategory  = Object.fromEntries(
    categories.map(cat => [cat, dishes.filter(d => d.category === cat)])
  )
  // Default to All so owners see the whole menu without tab-hunting.
  const activeCat   = category || ALL_CATEGORIES
  const catDishes   = activeCat === ALL_CATEGORIES ? dishes : (byCategory[activeCat] ?? [])
  const todayManila = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
  const visibleDishes = dishSearch.trim()
    ? dishes.filter(d => d.name.toLowerCase().includes(dishSearch.toLowerCase()))
    : catDishes

  const subtotal      = order.reduce((s, i) => s + i.qty * i.unitPrice, 0)
  const statutory     = discountType === 'senior' || discountType === 'pwd'
  const discountInput: DiscountInput = statutory
    ? { kind: discountType as 'senior' | 'pwd', qualified: parseInt(qualifiedVal, 10) || 0, diners: parseInt(dinersVal, 10) || 0 }
    : discountVal.trim() === '' ? { kind: 'none' }
    : discountType === '%' ? { kind: 'regular', percent: parseFloat(discountVal) || 0 }
    : { kind: 'regular', amount: pesosToCents(discountVal) || 0 }
  const servicePercent = parseFloat(serviceChargeVal) || 0
  // The same sums the server runs, so the total shown is the total saved.
  const billResult    = computeBill({ subtotal, vatRegistered, discount: discountInput, servicePercent })
  const billError     = 'error' in billResult ? billResult.error : ''
  const bill          = 'error' in billResult ? null : billResult
  const discount      = bill ? bill.regularDiscount + bill.vatRemoved + bill.statutoryDiscount : 0
  const serviceCharge = bill?.serviceCharge ?? 0
  const total         = bill?.total ?? subtotal
  const cashReceived  = payMethod === 'cash' ? pesosToCents(cashVal) : NaN
  const change        = Number.isNaN(cashReceived) ? null : changeDue(total, cashReceived)
  const cashShort     = !Number.isNaN(cashReceived) && change === null

  // A split bill: every part but the last is typed, the last takes what's left.
  const splitTyped    = splitRows.slice(0, -1).map(r => pesosToCents(r.val))
  const splitLeft     = total - splitTyped.reduce((a, c) => a + (Number.isNaN(c) ? 0 : c), 0)
  const splitError    = !split ? ''
    : splitTyped.some(c => Number.isNaN(c) || c <= 0) ? 'Enter each amount.'
    : splitLeft <= 0 ? 'The amounts cover the whole bill. Remove a part or lower one.'
    : ''
  const splitParts: PaymentPart[] = split && !splitError
    ? splitRows.map((r, i) => ({ method: r.method, amount: i < splitRows.length - 1 ? splitTyped[i] : splitLeft }))
    : []

  function addItem(dish: DishOption) {
    setOrder(prev => {
      const ex = prev.find(i => i.dishId === dish.id)
      if (ex) return prev.map(i => i.dishId === dish.id ? { ...i, qty: i.qty + 1 } : i)
      return [...prev, { dishId: dish.id, dishName: dish.name, qty: 1, unitPrice: dish.price, unitCost: dish.foodCost }]
    })
  }

  function changeQty(dishId: string, delta: number) {
    setOrder(prev =>
      prev.map(i => i.dishId === dishId ? { ...i, qty: i.qty + delta } : i).filter(i => i.qty > 0)
    )
  }

  function resetPOS() {
    setOrder([]); setChannel('dine_in'); setNote('')
    setError(''); setCategory(categories[0] ?? '')
    setDiscountType('%'); setDiscountVal('')
    setHolderName(''); setHolderId(''); setQualifiedVal('1'); setDinersVal('1')
    setServiceChargeVal(''); setTableNum(''); setCustomerName(''); setCashVal('')
    setPayMethod('cash'); setSplit(false); setSplitRows(SPLIT_START)
  }

  async function handleToggleSoldOut(dishId: string) {
    await toggleSoldOut(dishId)
    router.refresh()
  }

  async function handleCharge() {
    if (order.length === 0) { setError('Add at least one item.'); return }
    if (billError) { setError(billError); return }
    if (statutory && (!holderName.trim() || !holderId.trim())) {
      setError('Enter the name and ID number on the senior citizen or PWD ID.'); return
    }
    if (split && splitError) { setError(splitError); return }
    setLoading(true); setError('')
    let result: { error?: string; receiptNo?: number | null } | undefined
    try {
      result = await logSale({
        channel: channel as 'dine_in' | 'takeout' | 'delivery' | 'other',
        total,
        note,
        items: order,
        customerName: customerName.trim() || undefined,
        // Dine-in & takeout flow through the kitchen; delivery/other skip it
        // because those usually arrive via aggregator apps that confirm prep
        // elsewhere. Owner can still bump them from the Sales page later.
        sendToKitchen: channel === 'dine_in' || channel === 'takeout',
        paymentMethod: split ? splitParts[0]?.method : payMethod,
        payments: split ? splitParts : undefined,
        bill: {
          discount: discountInput,
          servicePercent,
          holderName: statutory ? holderName.trim() : undefined,
          holderIdNumber: statutory ? holderId.trim() : undefined,
        },
      })
    } catch {
      setError('Sale couldn\'t save — check your connection and try again.')
      setLoading(false)
      return
    }
    if (result?.error) { setError(result.error); setLoading(false); return }
    const receiptData: ReceiptData = {
      items: [...order],
      slip: {
        receiptNo:     result?.receiptNo ?? null,
        soldAt:        new Date(),
        channelLabel:  CHANNELS.find(c => c.value === channel)?.label ?? channel,
        items:         order.map(i => ({ key: i.dishId, name: i.dishName, qty: i.qty, unitPrice: i.unitPrice })),
        bill: bill && {
          ...bill,
          holderName: statutory ? holderName.trim() : null,
          holderIdNumber: statutory ? holderId.trim() : null,
        },
        total,
        note,
        tableNum:      tableNum.trim(),
        customerName:  customerName.trim(),
        cashReceived:  !split && change !== null ? cashReceived : null,
        change:        split ? null : change,
        payments:      split ? splitParts : [{ method: payMethod, amount: total }],
      },
    }
    toast('Sale logged')
    setLoading(false)
    resetPOS()
    setReceipt(receiptData)
  }

  return (
    <>

      {/* ── Layout: Left menu + Right cart ────────────────────────────────── */}
      <div className="flex-1 flex min-w-0 overflow-hidden">

        {/* Left: Menu */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">

          {/* Top bar */}
          <div className="flex items-center gap-3 px-5 py-3 border-b border-hair shrink-0">
            <div className="w-7 h-7 rounded-lg bg-accent-dim flex items-center justify-center shrink-0 text-accent">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <rect x="1" y="3.5" width="12" height="9" rx="1.2" stroke="currentColor" strokeWidth="1.3"/>
                <path d="M4 3.5V3a3 3 0 016 0v.5M5 8h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
              </svg>
            </div>
            <span className="text-sm font-semibold text-ink">POS</span>
            <span className="hidden sm:inline text-xs text-ink-4">·</span>
            <span className="hidden sm:inline text-sm text-ink-4 truncate">{venueName}</span>
            <div className="flex-1" />
            <div className="relative min-w-0 flex-1 sm:flex-none">
              <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4 pointer-events-none" width="12" height="12" viewBox="0 0 12 12" fill="none">
                <circle cx="5" cy="5" r="3.5" stroke="currentColor" strokeWidth="1.3"/>
                <path d="M8 8l2.5 2.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
              </svg>
              <input
                type="text"
                value={dishSearch}
                onChange={e => setDishSearch(e.target.value)}
                placeholder="Search dishes…"
                className="pl-7 pr-3 py-1.5 rounded-lg bg-surface-2 border border-hair text-xs text-ink placeholder:text-ink-4 w-full sm:w-36 focus:outline-none focus:border-accent transition-colors"
              />
            </div>
            <span className="hidden md:inline text-xs text-ink-4 tabular whitespace-nowrap">
              {new Date().toLocaleString('en-PH', {
                timeZone: 'Asia/Manila', month: 'short', day: 'numeric',
                hour: '2-digit', minute: '2-digit',
              })}
            </span>
          </div>

          {/* Category tabs (with "All" first so the whole menu is one tap away) */}
          {categories.length > 1 && (
            <div className="flex gap-1.5 px-4 py-2.5 border-b border-hair overflow-x-auto shrink-0 scrollbar-none">
              <button
                key={ALL_CATEGORIES}
                onClick={() => { setCategory(ALL_CATEGORIES); setDishSearch('') }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors active:scale-[0.97] ${
                  activeCat === ALL_CATEGORIES
                    ? 'bg-accent text-canvas'
                    : 'bg-surface-2 text-ink-3 hover:bg-surface-3 hover:text-ink'
                }`}
              >
                All <span className="opacity-60">· {dishes.length}</span>
              </button>
              {categories.map(cat => (
                <button
                  key={cat}
                  onClick={() => { setCategory(cat); setDishSearch('') }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors active:scale-[0.97] ${
                    activeCat === cat
                      ? 'bg-accent text-canvas'
                      : 'bg-surface-2 text-ink-3 hover:bg-surface-3 hover:text-ink'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {/* Dish tiles */}
          <div className="flex-1 overflow-y-auto p-4">
            {dishes.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 gap-2 text-ink-4">
                <p className="text-sm">No menu items yet</p>
                <a href="/menu" className="text-xs text-accent hover:underline">Add dishes in Menu</a>
              </div>
            ) : visibleDishes.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 gap-2 text-ink-4">
                <p className="text-sm">No dishes match &ldquo;{dishSearch}&rdquo;</p>
              </div>
            ) : (() => {
              // When "All" is selected and the user isn't searching, group dishes
              // under category headers so the whole menu stays scannable.
              const isAllView = activeCat === ALL_CATEGORIES && !dishSearch.trim() && categories.length > 1
              const dishTile = (dish: DishOption) => {
                const inOrder   = order.find(i => i.dishId === dish.id)
                const isSoldOut = dish.soldOutDate === todayManila
                return (
                  <div
                    key={dish.id}
                    role="button"
                    tabIndex={isSoldOut ? -1 : 0}
                    onClick={() => { if (!isSoldOut) addItem(dish) }}
                    onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !isSoldOut) { e.preventDefault(); addItem(dish) } }}
                    className={`relative group text-left p-4 rounded-xl border transition-all select-none ${
                      isSoldOut
                        ? 'border-hair bg-surface opacity-50'
                        : inOrder
                          ? 'border-accent bg-accent/8 shadow-sm cursor-pointer active:scale-[0.97]'
                          : 'border-hair bg-surface hover:border-hair-2 hover:bg-surface-2 cursor-pointer active:scale-[0.97]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); handleToggleSoldOut(dish.id) }}
                      className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide leading-none transition-all ${
                        isSoldOut
                          ? 'bg-danger/20 text-danger border border-danger/20'
                          : 'opacity-0 group-hover:opacity-100 bg-surface-3 text-ink-4 hover:bg-danger/10 hover:text-danger'
                      }`}
                    >
                      {isSoldOut ? 'Sold Out' : '×'}
                    </button>
                    {!isSoldOut && inOrder && (
                      <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-accent text-canvas text-[10px] font-bold flex items-center justify-center leading-none">
                        {inOrder.qty}
                      </span>
                    )}
                    <p className="text-[13px] font-semibold text-ink leading-snug pr-6 line-clamp-2">{dish.name}</p>
                    <p className="text-sm font-bold text-accent mt-2 tabular">{formatCurrency(dish.price)}</p>
                  </div>
                )
              }
              if (!isAllView) {
                return (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                    {visibleDishes.map(dishTile)}
                  </div>
                )
              }
              return (
                <div className="space-y-6">
                  {categories.map(cat => (
                    <section key={cat}>
                      <div className="flex items-center gap-3 mb-3">
                        <span className="w-1 h-5 rounded-full bg-accent shrink-0" aria-hidden="true" />
                        <h3 className="text-lg font-extrabold text-ink uppercase tracking-wide leading-none">{cat}</h3>
                        <span className="h-px flex-1 bg-hair" />
                        <span className="text-xs font-bold tabular text-ink-3">{byCategory[cat].length}</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                        {byCategory[cat].map(dishTile)}
                      </div>
                    </section>
                  ))}
                </div>
              )
            })()}
          </div>
        </div>

        {/* Right: Cart — always visible md+, full-screen overlay on mobile */}
        <div className={`flex flex-col border-l border-hair bg-surface shrink-0 md:w-72 xl:w-80 ${mobileCartOpen ? 'fixed inset-0 z-50 bg-canvas w-full border-l-0' : 'hidden md:flex'}`}>

          <div className="px-4 py-3 border-b border-hair shrink-0 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setMobileCartOpen(false)}
                className="md:hidden p-1 -ml-1 text-ink-4 hover:text-ink transition-colors"
                aria-label="Back to menu"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </button>
              <p className="text-xs font-semibold text-ink-3 uppercase tracking-wider">Order</p>
            </div>
            {order.length > 0 && (
              <button
                onClick={() => setOrder([])}
                className="text-[11px] text-ink-4 hover:text-danger transition-colors active:scale-[0.95]"
              >
                Clear
              </button>
            )}
          </div>

          {/* Order items */}
          <div className="flex-1 overflow-y-auto">
            {order.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-32 text-ink-4 gap-1.5">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" opacity="0.5">
                  <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4M3 6h18M16 10a4 4 0 01-8 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <p className="text-xs">Tap items to add</p>
              </div>
            ) : (
              <div className="divide-y divide-hair">
                {order.map(item => (
                  <div key={item.dishId} className="flex items-center gap-2 px-4 py-2.5">
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] text-ink leading-snug truncate">{item.dishName}</p>
                      <p className="text-[11px] text-ink-4 tabular mt-0.5">{formatCurrency(item.unitPrice)}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => changeQty(item.dishId, -1)}
                        className="w-6 h-6 rounded-md bg-surface-2 hover:bg-danger/15 text-ink-2 hover:text-danger flex items-center justify-center text-sm font-medium transition-colors active:scale-[0.9]"
                      >
                        −
                      </button>
                      <span className="w-6 text-center text-sm font-semibold tabular text-ink">{item.qty}</span>
                      <button
                        onClick={() => changeQty(item.dishId, 1)}
                        className="w-6 h-6 rounded-md bg-surface-2 hover:bg-accent/15 text-ink-2 hover:text-accent flex items-center justify-center text-sm font-medium transition-colors active:scale-[0.9]"
                      >
                        +
                      </button>
                    </div>
                    <span className="text-[13px] font-semibold text-ink tabular w-16 text-right shrink-0">
                      {formatCurrency(item.qty * item.unitPrice)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cart footer */}
          <div className="border-t border-hair p-4 space-y-3 shrink-0">

            {/* Channel */}
            <div>
              <p className="text-[10px] text-ink-4 uppercase tracking-wider font-semibold mb-1.5">Channel</p>
              <div className="flex gap-1 flex-wrap">
                {CHANNELS.map(c => (
                  <button
                    key={c.value}
                    onClick={() => setChannel(c.value)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors active:scale-[0.95] ${
                      channel === c.value
                        ? 'bg-accent text-canvas'
                        : 'bg-surface-2 text-ink-3 hover:bg-surface-3 hover:text-ink'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Customer name — for "Order for Lina!" call-outs */}
            <div>
              <p className="text-[10px] text-ink-4 uppercase tracking-wider font-semibold mb-1.5">
                Customer name <span className="normal-case font-normal">(optional)</span>
              </p>
              <input
                type="text"
                value={customerName}
                onChange={e => setCustomerName(e.target.value)}
                placeholder="Lina, Juan, Ate Pen…"
                maxLength={48}
                autoComplete="off"
                className="w-full px-2.5 py-1.5 rounded-lg bg-canvas border border-hair text-[12px] text-ink placeholder:text-ink-4"
              />
            </div>

            {/* Table # + Note */}
            <div>
              {channel === 'dine_in' ? (
                <>
                  <div className="flex gap-2 mb-1.5">
                    <p className="text-[10px] text-ink-4 uppercase tracking-wider font-semibold w-20 shrink-0">Table #</p>
                    <p className="text-[10px] text-ink-4 uppercase tracking-wider font-semibold flex-1">
                      Note <span className="normal-case font-normal">(optional)</span>
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={tableNum}
                      onChange={e => setTableNum(e.target.value)}
                      placeholder="—"
                      className="w-20 shrink-0 px-2.5 py-1.5 rounded-lg bg-canvas border border-hair text-[12px] text-ink placeholder:text-ink-4 text-center"
                    />
                    <input
                      type="text"
                      value={note}
                      onChange={e => setNote(e.target.value)}
                      placeholder="special req…"
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-canvas border border-hair text-[12px] text-ink placeholder:text-ink-4"
                    />
                  </div>
                </>
              ) : (
                <>
                  <p className="text-[10px] text-ink-4 uppercase tracking-wider font-semibold mb-1.5">
                    Note <span className="normal-case font-normal">(optional)</span>
                  </p>
                  <input
                    type="text"
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder="special req…"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-canvas border border-hair text-[12px] text-ink placeholder:text-ink-4"
                  />
                </>
              )}
            </div>

            {/* Discount */}
            <div>
              <p className="text-[10px] text-ink-4 uppercase tracking-wider font-semibold mb-1.5">Discount</p>
              <div role="radiogroup" aria-label="Discount type" className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-surface-2 border border-hair mb-1.5">
                {([['%', '%'], ['₱', '₱'], ['senior', 'Senior'], ['pwd', 'PWD']] as [DiscountMode, string][]).map(([mode, label]) => {
                  const locked = (mode === 'senior' || mode === 'pwd') && !statutoryReady
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={discountType === mode}
                      disabled={locked}
                      title={locked ? 'Needs a quick database update first (npm run db:apply-manual).' : undefined}
                      onClick={() => { setDiscountType(mode); setDiscountVal('') }}
                      className={`py-1.5 rounded-lg text-xs font-semibold transition-all active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed ${discountType === mode ? 'bg-canvas text-ink shadow-sm border border-hair' : 'text-ink-3 hover:text-ink'}`}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
              {!statutory ? (
                <div className="flex items-center gap-1.5">
                  {discountType === '%' && (
                    <>
                      <button onClick={() => setDiscountVal('10')} className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors active:scale-[0.95] shrink-0 ${discountVal === '10' ? 'border-accent bg-accent/10 text-accent' : 'border-hair bg-surface-2 text-ink-3 hover:text-ink'}`}>10%</button>
                      <button onClick={() => setDiscountVal('20')} className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors active:scale-[0.95] shrink-0 ${discountVal === '20' ? 'border-accent bg-accent/10 text-accent' : 'border-hair bg-surface-2 text-ink-3 hover:text-ink'}`}>20%</button>
                    </>
                  )}
                  <input
                    type="number"
                    min="0"
                    step={discountType === '%' ? '1' : '0.01'}
                    value={discountVal}
                    onChange={e => setDiscountVal(e.target.value)}
                    placeholder={discountType === '%' ? '0' : '0.00'}
                    aria-label={discountType === '%' ? 'Discount percent' : 'Discount amount'}
                    className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-canvas border border-hair text-xs text-ink tabular placeholder:text-ink-4"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text" value={holderName} onChange={e => setHolderName(e.target.value)} maxLength={80}
                      placeholder="Name on ID" aria-label="Name on the ID"
                      className="min-w-0 px-2.5 py-1.5 rounded-lg bg-canvas border border-hair text-[12px] text-ink placeholder:text-ink-4"
                    />
                    <input
                      type="text" value={holderId} onChange={e => setHolderId(e.target.value)} maxLength={40}
                      placeholder={discountType === 'senior' ? 'OSCA / SC ID no.' : 'PWD ID no.'} aria-label="ID number"
                      className="min-w-0 px-2.5 py-1.5 rounded-lg bg-canvas border border-hair text-[12px] text-ink tabular placeholder:text-ink-4"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-ink-3">
                    <input
                      type="number" min="1" max={MAX_DINERS} value={qualifiedVal} onChange={e => setQualifiedVal(e.target.value)}
                      aria-label={discountType === 'senior' ? 'Seniors' : 'PWDs'}
                      className="w-12 px-2 py-1 rounded-lg bg-canvas border border-hair text-xs text-ink tabular text-center"
                    />
                    <span>{discountType === 'senior' ? 'senior' : 'PWD'} of</span>
                    <input
                      type="number" min="1" max={MAX_DINERS} value={dinersVal} onChange={e => setDinersVal(e.target.value)}
                      aria-label="Diners in all"
                      className="w-12 px-2 py-1 rounded-lg bg-canvas border border-hair text-xs text-ink tabular text-center"
                    />
                    <span>diners</span>
                  </div>
                  <p className="text-[10.5px] text-ink-4 leading-snug">
                    {vatRegistered
                      ? '12% VAT comes off their share, then 20%. '
                      : '20% off their share. '}
                    Only one ID per bill; it can&rsquo;t be combined with another discount.
                  </p>
                </div>
              )}
              {billError ? (
                <p className="text-[11px] text-danger mt-1">{billError}</p>
              ) : discount > 0 && (
                <p className="text-[11px] text-danger mt-1 text-right tabular">
                  −{formatCurrency(discount)} {statutory ? (discountType === 'senior' ? 'senior discount' : 'PWD discount') + (bill && bill.vatRemoved > 0 ? ' incl. VAT' : '') : 'discount'}
                </p>
              )}
            </div>

            {/* Service Charge */}
            <div>
              <p className="text-[10px] text-ink-4 uppercase tracking-wider font-semibold mb-1.5">Service Charge</p>
              <div className="flex items-center gap-1.5">
                <button onClick={() => setServiceChargeVal('10')} className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors active:scale-[0.95] shrink-0 ${serviceChargeVal === '10' ? 'border-accent bg-accent/10 text-accent' : 'border-hair bg-surface-2 text-ink-3 hover:text-ink'}`}>10%</button>
                <button onClick={() => setServiceChargeVal('12')} className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors active:scale-[0.95] shrink-0 ${serviceChargeVal === '12' ? 'border-accent bg-accent/10 text-accent' : 'border-hair bg-surface-2 text-ink-3 hover:text-ink'}`}>12%</button>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={serviceChargeVal}
                  onChange={e => setServiceChargeVal(e.target.value)}
                  placeholder="0"
                  className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-canvas border border-hair text-xs text-ink tabular placeholder:text-ink-4"
                />
                <span className="text-xs text-ink-4 shrink-0">%</span>
              </div>
              {serviceCharge > 0 && (
                <p className="text-[11px] text-accent mt-1 text-right tabular">
                  +{formatCurrency(serviceCharge)} service charge
                </p>
              )}
            </div>

            {/* Total row */}
            <div className="flex items-baseline justify-between pt-1 border-t border-hair">
              <span className="text-xs font-semibold text-ink-3 uppercase tracking-wider">Total</span>
              <span className="text-2xl font-bold tabular text-accent">{formatCurrency(total)}</span>
            </div>

            {/* How the customer pays. Saved with the sale for the day's totals and the drawer count. */}
            <div>
              <p className="text-[10px] text-ink-4 uppercase tracking-wider font-semibold mb-1.5">Paid by</p>
              <div role="radiogroup" aria-label="Paid by" className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-surface-2 border border-hair">
                {POS_METHODS.map(m => {
                  const on = !split && payMethod === m
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => { setSplit(false); setPayMethod(m); if (m !== 'cash') setCashVal('') }}
                      className={`py-1.5 rounded-lg text-xs font-semibold transition-all active:scale-[0.97] ${on ? 'bg-canvas text-ink shadow-sm border border-hair' : 'text-ink-3 hover:text-ink'}`}
                    >
                      {PAYMENT_LABEL[m]}
                    </button>
                  )
                })}
                <button
                  type="button"
                  role="radio"
                  aria-checked={split}
                  onClick={() => { setSplit(true); setCashVal('') }}
                  title="Part cash, part GCash, or any mix"
                  className={`py-1.5 rounded-lg text-xs font-semibold transition-all active:scale-[0.97] ${split ? 'bg-canvas text-ink shadow-sm border border-hair' : 'text-ink-3 hover:text-ink'}`}
                >
                  Split
                </button>
              </div>
            </div>

            {/* Split bill: type every part but the last; the last takes what's left. */}
            {split && total > 0 && (
              <div className="space-y-1.5">
                {splitRows.map((row, i) => {
                  const last = i === splitRows.length - 1
                  return (
                    <div key={i} className="flex items-center gap-1.5">
                      <select
                        value={row.method}
                        onChange={e => setSplitRows(rows => rows.map((r, j) => j === i ? { ...r, method: e.target.value as PaymentMethod } : r))}
                        aria-label={`Part ${i + 1} paid by`}
                        className="w-[5.5rem] shrink-0 px-2 py-1.5 rounded-lg bg-surface-2 border border-hair text-xs font-medium text-ink focus:outline-none focus:border-accent"
                      >
                        {POS_METHODS.map(m => <option key={m} value={m}>{PAYMENT_LABEL[m]}</option>)}
                      </select>
                      {last ? (
                        <div className={`flex-1 px-2.5 py-1.5 rounded-lg border border-dashed text-xs tabular ${splitLeft > 0 ? 'border-hair text-ink-2' : 'border-danger/40 text-danger'}`}>
                          {splitLeft > 0 ? `${formatCurrency(splitLeft)} (the rest)` : 'Nothing left'}
                        </div>
                      ) : (
                        <div className="relative flex-1">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-ink-4">₱</span>
                          <input
                            inputMode="decimal"
                            value={row.val}
                            onChange={e => setSplitRows(rows => rows.map((r, j) => j === i ? { ...r, val: e.target.value } : r))}
                            placeholder="Amount"
                            aria-label={`Part ${i + 1} amount in pesos`}
                            className="w-full pl-6 pr-2 py-1.5 rounded-lg bg-surface-2 border border-hair text-xs text-ink tabular placeholder:text-ink-4 focus:outline-none focus:border-accent transition-colors"
                          />
                        </div>
                      )}
                      {splitRows.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setSplitRows(rows => rows.filter((_, j) => j !== i))}
                          aria-label={`Remove part ${i + 1}`}
                          className="w-6 h-6 shrink-0 rounded-md text-ink-4 hover:text-danger hover:bg-danger/10 flex items-center justify-center transition-colors"
                        >
                          <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
                        </button>
                      )}
                    </div>
                  )
                })}
                {splitRows.length < MAX_SPLIT && (
                  <button
                    type="button"
                    onClick={() => setSplitRows(rows => [...rows.slice(0, -1), { method: 'card', val: '' }, rows[rows.length - 1]])}
                    className="text-[11px] font-medium text-ink-3 hover:text-accent transition-colors"
                  >
                    + Add another method
                  </button>
                )}
                {splitError && splitTyped.every(c => !Number.isNaN(c)) && (
                  <p className="text-[11px] text-danger">{splitError}</p>
                )}
              </div>
            )}

            {/* Cash received: optional. Tap a likely amount or type it to see the change. */}
            {total > 0 && !split && payMethod === 'cash' && (
              <div>
                <p className="text-[10px] text-ink-4 uppercase tracking-wider font-semibold mb-1.5">Cash received</p>
                <div className="flex gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
                  {quickCashAmounts(total).map(a => {
                    const on = cashReceived === a
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => setCashVal(on ? '' : String(a / 100))}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border tabular whitespace-nowrap transition-colors active:scale-[0.95] shrink-0 ${on ? 'border-accent bg-accent/10 text-accent' : 'border-hair bg-surface-2 text-ink-3 hover:text-ink'}`}
                      >
                        {a === total ? 'Exact' : formatCurrency(a)}
                      </button>
                    )
                  })}
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-ink-4">₱</span>
                    <input
                      inputMode="decimal"
                      value={cashVal}
                      onChange={e => setCashVal(e.target.value)}
                      placeholder="Other amount"
                      aria-label="Cash received in pesos"
                      className="w-full pl-6 pr-2 py-1.5 rounded-lg bg-surface-2 border border-hair text-xs text-ink tabular placeholder:text-ink-4 focus:outline-none focus:border-accent transition-colors"
                    />
                  </div>
                  {change !== null && (
                    <span className="text-sm font-semibold tabular text-success whitespace-nowrap">Change {formatCurrency(change)}</span>
                  )}
                  {cashShort && (
                    <span className="text-xs font-medium tabular text-danger whitespace-nowrap">{formatCurrency(total - cashReceived)} short</span>
                  )}
                </div>
              </div>
            )}

            {error && <p className="text-xs text-danger">{error}</p>}

            <button
              onClick={handleCharge}
              disabled={loading || order.length === 0}
              className="w-full py-3 rounded-xl btn-primary font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {loading ? (
                'Processing…'
              ) : (
                <>
                  Charge{total > 0 ? ` ${formatCurrency(total)}` : ''}
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ── Mobile floating "View Order" bar ─────────────────────────────────── */}
      {order.length > 0 && !mobileCartOpen && (
        <div className="md:hidden fixed bottom-0 inset-x-0 z-40 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-canvas/90 backdrop-blur-xl border-t border-hair">
          <button
            onClick={() => setMobileCartOpen(true)}
            className="w-full py-3 btn-primary rounded-xl text-sm font-semibold flex items-center justify-between px-5"
          >
            <span className="tabular">{order.reduce((s, i) => s + i.qty, 0)} item{order.reduce((s, i) => s + i.qty, 0) !== 1 ? 's' : ''}</span>
            <span>View Order</span>
            <span className="tabular">{formatCurrency(total)}</span>
          </button>
        </div>
      )}

      {/* ── Receipt Modal ───────────────────────────────────────────────────── */}
      <Modal
        open={!!receipt}
        onClose={() => setReceipt(null)}
        title="Receipt"
        icon={
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M2 1h10v12l-1.5-1.5L9 13l-1.5-1.5L6 13l-1.5-1.5L3 13l-1.5-1.5L0 13V1h2zm0 0" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
            <path d="M4 5h6M4 7.5h6M4 10h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
          </svg>
        }
      >
        {receipt && (
          <>
            <ReceiptSlip data={receipt.slip} venueName={venueName} vatRegistered={vatRegistered} profile={profile} />

            {/* Kitchen margin summary — owner-facing, hidden from print */}
            {(() => {
              const foodCost   = receipt.items.reduce((s, i) => s + i.qty * i.unitCost, 0)
              const grossProfit = receipt.slip.total - foodCost
              const marginPct   = receipt.slip.total > 0 ? (grossProfit / receipt.slip.total) * 100 : null
              if (foodCost === 0) return null
              return (
                <div className="print:hidden mt-3 rounded-lg bg-surface-2 border border-hair px-3 py-2.5 space-y-1.5">
                  <p className="text-[10px] font-semibold text-ink-4 uppercase tracking-widest">Kitchen summary</p>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-ink-3">Food cost</span>
                    <span className="tabular text-warn font-medium">{formatCurrency(foodCost)}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-ink-3">Gross profit</span>
                    <span className={`tabular font-semibold ${grossProfit >= 0 ? 'text-success' : 'text-danger'}`}>
                      {formatCurrency(grossProfit)}
                      {marginPct !== null && (
                        <span className="ml-1.5 font-normal text-ink-4">({marginPct.toFixed(0)}%)</span>
                      )}
                    </span>
                  </div>
                </div>
              )
            })()}

            <div className="flex gap-2 pt-4 mt-1">
              <button
                onClick={() => setReceipt(null)}
                className="flex-1 py-2 btn-secondary rounded-lg text-sm"
              >
                Close
              </button>
              <button
                onClick={() => window.print()}
                className="flex-1 py-2 btn-primary rounded-lg text-sm flex items-center justify-center gap-2"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M3.5 5V2h7v3M3.5 10.5H2A.5.5 0 011.5 10V5.5A.5.5 0 012 5h10a.5.5 0 01.5.5V10a.5.5 0 01-.5.5h-1.5M3.5 8.5h7V12h-7V8.5z" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                Print
              </button>
            </div>
            <button
              onClick={() => setReceipt(null)}
              className="w-full mt-2 py-1.5 text-xs text-ink-4 hover:text-accent transition-colors text-center"
            >
              New order →
            </button>
          </>
        )}
      </Modal>
    </>
  )
}
