'use client'

import { PAYMENT_LABEL, type PaymentPart } from '@/lib/payments'
import { formatReceiptNo, receiptTitle, type BusinessProfile } from '@/lib/receipts'
import { DISCOUNT_LABEL, billVat, isStatutory, type DiscountKind } from '@/lib/discounts'
import { formatCurrencyExact as formatCurrency } from '@/lib/utils'

export interface SlipBill {
  kind: DiscountKind
  subtotal: number
  regularDiscount: number
  vatRemoved: number
  statutoryDiscount: number
  vatExemptSales: number
  serviceCharge: number
  qualified: number
  diners: number
  holderName?: string | null
  holderIdNumber?: string | null
}

export interface SlipData {
  receiptNo: number | null
  soldAt: Date
  channelLabel: string
  tableNum?: string
  note?: string
  customerName?: string
  items: { key: string; name: string; qty: number; unitPrice: number }[]
  /** How the total was reached. null for an older sale with no breakdown saved. */
  bill: SlipBill | null
  total: number
  payments: PaymentPart[]
  cashReceived?: number | null
  change?: number | null
  /** Set when this is a copy printed later. */
  reprintedAt?: Date | null
  voided?: boolean
}

const fmtTime = (d: Date) => d.toLocaleString('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

function Line({ label, value, tone = 'muted', small }: { label: string; value: string; tone?: 'muted' | 'red' | 'strong'; small?: boolean }) {
  const color = tone === 'red' ? '#dc2626' : tone === 'strong' ? '#111' : '#6b7280'
  return (
    <div className={`flex items-baseline justify-between gap-3 ${small ? 'text-xs' : 'text-sm'}`}>
      <span style={{ color }}>{label}</span>
      <span className="tabular shrink-0" style={{ color: tone === 'muted' ? '#374151' : color }}>{value}</span>
    </div>
  )
}

/**
 * The printed receipt, shared by the POS and the Sales page reprint. Prints on
 * its own: everything else on the page is hidden while printing.
 */
export default function ReceiptSlip({
  data, venueName, vatRegistered, profile,
}: {
  data: SlipData
  venueName: string
  vatRegistered: boolean
  profile: BusinessProfile | null
}) {
  const b = data.bill
  const itemsTotal = data.items.reduce((t, i) => t + i.qty * i.unitPrice, 0)
  const subtotal = b?.subtotal ?? itemsTotal
  // An older sale with no saved breakdown: show any gap as one line.
  const legacyAdj = b ? 0 : data.total - itemsTotal
  const statutory = b && isStatutory(b.kind)
  const vat = billVat(data.total, b?.vatExemptSales ?? 0, b?.statutoryDiscount ?? 0, vatRegistered)
  const showSubtotal = !!b && (b.regularDiscount > 0 || b.serviceCharge > 0 || statutory) || legacyAdj !== 0
  const { title, notInvoice } = receiptTitle(profile)

  return (
    <>
      <style>{`
        @media print {
          * { visibility: hidden !important; }
          /* The modal animates in with a transform that would clip the slip;
             stop the animation so the slip can size to its full height. */
          .modal-enter {
            animation: none !important; transform: none !important; overflow: visible !important;
            height: auto !important; max-height: none !important;
          }
          #tenda-receipt-print, #tenda-receipt-print * {
            visibility: visible !important;
            -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;
          }
          #tenda-receipt-print {
            position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important;
            bottom: auto !important; height: auto !important; max-height: none !important;
            overflow: visible !important; background: #fff !important; color: #000 !important;
            padding: 32px 28px !important; max-width: 400px !important; margin: 0 auto !important;
            box-shadow: none !important; border-radius: 0 !important;
          }
        }
      `}</style>
      <div id="tenda-receipt-print" className="rounded-xl overflow-hidden" style={{ background: '#fff', color: '#111', fontFamily: 'inherit' }}>
        {/* Header */}
        <div className="px-5 pt-5 pb-4 text-center" style={{ borderBottom: '1px dashed #d1d5db' }}>
          <p className="text-lg font-bold tracking-tight" style={{ color: '#111' }}>{venueName}</p>
          {profile?.registeredName && profile.registeredName.trim() !== venueName.trim() && (
            <p className="text-[11px] font-medium" style={{ color: '#374151' }}>{profile.registeredName}</p>
          )}
          {profile?.address && <p className="text-[10px] leading-snug mt-0.5" style={{ color: '#6b7280' }}>{profile.address}</p>}
          {profile?.tin && (
            <p className="text-[10px] tabular mt-0.5" style={{ color: '#6b7280' }}>
              {vatRegistered ? 'VAT Reg TIN' : 'Non-VAT Reg TIN'} {profile.tin}
            </p>
          )}
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] mt-1.5" style={{ color: '#6b7280' }}>{title}</p>
          {data.reprintedAt && (
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] mt-1" style={{ color: '#111' }}>
              Reprint · {fmtTime(data.reprintedAt)}
            </p>
          )}
          {data.voided && (
            <p className="text-[11px] font-black uppercase tracking-[0.2em] mt-1" style={{ color: '#dc2626' }}>Void</p>
          )}
        </div>

        {data.customerName && (
          <div className="mx-5 mt-4 rounded-lg px-3 py-2 text-center" style={{ background: '#f3f4f6' }}>
            <p className="text-[9px] font-bold uppercase tracking-[0.15em]" style={{ color: '#9ca3af' }}>Order for</p>
            <p className="text-xl font-extrabold leading-tight mt-0.5" style={{ color: '#111' }}>{data.customerName}</p>
          </div>
        )}

        {/* Meta */}
        <div className="px-5 pt-4 pb-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-bold" style={{ color: '#374151' }}>
              {data.receiptNo ? `No. ${formatReceiptNo(data.receiptNo)}` : ''}
            </span>
            <span className="tabular" style={{ color: '#6b7280' }}>{fmtTime(data.soldAt)}</span>
          </div>
          <div className="flex items-center gap-2 text-xs flex-wrap">
            <span style={{ color: '#9ca3af' }}>Channel:</span>
            <span className="font-semibold" style={{ color: '#374151' }}>{data.channelLabel}</span>
            {data.tableNum && <span className="font-semibold" style={{ color: '#374151' }}>· Table {data.tableNum}</span>}
            {data.note && <span style={{ color: '#9ca3af' }}>· {data.note}</span>}
          </div>
        </div>

        {/* Items */}
        <div className="px-5 py-3 space-y-2" style={{ borderTop: '1px dashed #d1d5db' }}>
          {data.items.length === 0 && <p className="text-xs" style={{ color: '#9ca3af' }}>No item lines</p>}
          {data.items.map(item => (
            <div key={item.key} className="flex items-start gap-2 text-sm">
              <span className="flex-1 leading-snug" style={{ color: '#111' }}>{item.name}</span>
              <span className="tabular shrink-0 text-xs mt-0.5" style={{ color: '#9ca3af' }}>×{item.qty}</span>
              <span className="tabular font-semibold w-20 text-right shrink-0" style={{ color: '#111' }}>
                {formatCurrency(item.qty * item.unitPrice)}
              </span>
            </div>
          ))}
        </div>

        {/* Totals */}
        <div className="px-5 py-3 space-y-1.5" style={{ borderTop: '1px dashed #d1d5db' }}>
          {showSubtotal && <Line label="Subtotal" value={formatCurrency(subtotal)} />}
          {b && b.regularDiscount > 0 && <Line label="Discount" value={`−${formatCurrency(b.regularDiscount)}`} tone="red" />}
          {b && statutory && b.vatRemoved > 0 && (
            <Line label={`Less 12% VAT (${b.qualified === b.diners ? 'exempt' : `${b.qualified} of ${b.diners} diners`})`} value={`−${formatCurrency(b.vatRemoved)}`} tone="red" />
          )}
          {b && statutory && (
            <Line
              label={`Less 20% ${b.kind === 'senior' ? 'senior citizen' : 'PWD'} discount${!vatRegistered && b.qualified !== b.diners ? ` (${b.qualified} of ${b.diners} diners)` : ''}`}
              value={`−${formatCurrency(b.statutoryDiscount)}`} tone="red"
            />
          )}
          {b && b.serviceCharge > 0 && <Line label="Service charge" value={`+${formatCurrency(b.serviceCharge)}`} />}
          {legacyAdj !== 0 && <Line label="Adjustments" value={`${legacyAdj < 0 ? '−' : '+'}${formatCurrency(Math.abs(legacyAdj))}`} tone={legacyAdj < 0 ? 'red' : 'muted'} />}
          {vatRegistered && (
            <>
              <Line small label="VATable sales" value={formatCurrency(vat.vatable)} />
              <Line small label="VAT (12%)" value={formatCurrency(vat.vat)} />
              {vat.exempt > 0 && <Line small label="VAT-exempt sales" value={formatCurrency(vat.exempt)} />}
            </>
          )}
          <div className="flex items-baseline justify-between pt-2 mt-1" style={{ borderTop: '2px solid #111' }}>
            <span className="text-xs font-bold uppercase tracking-wider" style={{ color: '#111' }}>{vatRegistered ? 'Total (VAT incl.)' : 'Total'}</span>
            <span className="text-2xl font-black tabular" style={{ color: '#111' }}>{formatCurrency(data.total)}</span>
          </div>
        </div>

        {/* Payments */}
        {data.payments.length > 1 ? (
          <div className="px-5 pb-3 space-y-1">
            {data.payments.map(p => <Line key={p.method} label={PAYMENT_LABEL[p.method]} value={formatCurrency(p.amount)} />)}
          </div>
        ) : data.payments[0] && data.payments[0].method !== 'cash' && (
          <div className="px-5 pb-3"><Line label="Paid by" value={PAYMENT_LABEL[data.payments[0].method]} /></div>
        )}
        {data.cashReceived != null && data.change != null && (
          <div className="px-5 pb-3 space-y-1">
            <Line label="Cash" value={formatCurrency(data.cashReceived)} />
            <Line label="Change" value={formatCurrency(data.change)} tone="strong" />
          </div>
        )}

        {/* Senior citizen / PWD record */}
        {b && statutory && (
          <div className="px-5 py-3 space-y-1.5" style={{ borderTop: '1px dashed #d1d5db' }}>
            <p className="text-[9px] font-bold uppercase tracking-[0.15em]" style={{ color: '#9ca3af' }}>{DISCOUNT_LABEL[b.kind]}</p>
            <Line small label="Name" value={b.holderName ?? ''} tone="strong" />
            <Line small label={b.kind === 'senior' ? 'OSCA / SC ID no.' : 'PWD ID no.'} value={b.holderIdNumber ?? ''} tone="strong" />
            <div className="flex items-end gap-2 text-xs pt-3">
              <span style={{ color: '#6b7280' }}>Signature</span>
              <span className="flex-1" style={{ borderBottom: '1px solid #9ca3af' }} />
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-5 pb-5 pt-3 text-center" style={{ borderTop: '1px dashed #d1d5db' }}>
          <p className="text-[10px] font-semibold whitespace-pre-line" style={{ color: '#9ca3af' }}>
            {profile?.receiptFooter || 'Thank you for your order!'}
          </p>
          {vatRegistered && <p className="text-[9px] mt-0.5" style={{ color: '#9ca3af' }}>Prices are VAT-inclusive</p>}
          {profile?.ptuNumber?.trim() && <p className="text-[9px] mt-0.5 tabular" style={{ color: '#9ca3af' }}>PTU No. {profile.ptuNumber}</p>}
          {notInvoice && <p className="text-[9px] mt-0.5" style={{ color: '#9ca3af' }}>This is not an official sales invoice.</p>}
        </div>
      </div>
    </>
  )
}
