import { redirect } from 'next/navigation'
import Link from 'next/link'
import { requireVenue } from '@/lib/queries/auth'
import { canSeeFinancials } from '@/lib/permissions'
import { getZReading, isZDate } from '@/lib/queries/zReading'
import { getBusinessProfile } from '@/lib/queries/receipts'
import { manilaDayBounds } from '@/lib/queries/dayClose'
import { formatCurrencyExact as formatCurrency } from '@/lib/utils'
import { formatReceiptNo, receiptTitle } from '@/lib/receipts'
import { PAYMENT_LABEL, PAYMENT_METHODS } from '@/lib/payments'
import { drawerCheck } from '@/lib/payments'
import ZReadingTools from './ZReadingTools'

export const metadata = { title: 'Z-reading — Tenda Pro' }
export const dynamic = 'force-dynamic'

const CHANNEL: Record<string, string> = { dine_in: 'Dine-in', takeout: 'Takeout', delivery: 'Delivery', other: 'Other' }

function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 text-[13px] ${strong ? 'font-semibold' : ''}`} style={{ color: muted ? '#6b7280' : '#111' }}>
      <span>{label}</span>
      <span className="tabular text-right">{value}</span>
    </div>
  )
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="px-6 py-4 space-y-1.5" style={{ borderTop: '1px dashed #d1d5db' }}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] mb-1" style={{ color: '#9ca3af' }}>{title}</p>
      {children}
    </div>
  )
}

/**
 * The end-of-day Z-reading, printable. Owner only: it shows the day's whole
 * takings, which staff counting the drawer don't see.
 */
export default async function ZReadingPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { venue, dbUser } = await requireVenue()
  if (!canSeeFinancials(dbUser)) redirect('/close-day')
  const { today } = manilaDayBounds()
  const asked = (await searchParams).date ?? today
  const date = isZDate(asked, today) ? asked : today

  const [z, profile] = await Promise.all([
    getZReading(venue.id, date, venue.vatRegistered),
    getBusinessProfile(venue.id),
  ])
  const printedAt = new Date().toLocaleString('en-PH', {
    timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
  const longDate = new Date(`${date}T12:00:00+08:00`).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
  })
  const p = profile ?? null
  const drawer = z.close ? drawerCheck({
    openingFloat: z.close.openingFloat, cashSales: z.close.cashSales, cashOut: z.close.cashOut, counted: z.close.countedCash,
  }) : null
  const adj = z.adjustments
  // Today, before the drawer is counted, the day is still open: this is an
  // X-reading (a reading so far), not the end-of-day Z-reading.
  const isX = date === today && !z.close
  const title = isX ? 'X-reading' : 'Z-reading'
  const methods = z.payments ? PAYMENT_METHODS.filter(m => z.payments![m] > 0) : []
  const paidTotal = z.payments ? PAYMENT_METHODS.reduce((t, m) => t + z.payments![m], 0) : 0

  return (
    <div className="p-4 sm:p-6 max-w-xl mx-auto w-full space-y-4">
      <style>{`
        @media print {
          * { visibility: hidden !important; animation: none !important; transition: none !important; }
          #z-print, #z-print * {
            visibility: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #z-print {
            position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important;
            margin: 0 auto !important; max-width: 420px !important;
            box-shadow: none !important; border: 0 !important; border-radius: 0 !important;
          }
        }
      `}</style>

      <div className="glass rounded-xl px-5 py-4 flex items-center gap-3 flex-wrap print:hidden">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-accent">Close of day</p>
          <h1 className="text-xl font-semibold text-ink tracking-tight">{title}</h1>
          <p className="text-sm text-ink-3 mt-0.5">
            {isX
              ? 'Today so far. It becomes the Z-reading once you count the drawer on Close Day.'
              : 'The day\u2019s totals in one printable slip.'}
          </p>
        </div>
        <ZReadingTools date={date} today={today} />
      </div>

      {z.receipts === null && (
        <p className="rounded-lg border border-warn/30 bg-warn/5 px-3 py-2.5 text-xs text-warn leading-relaxed print:hidden">
          Receipt numbers start after a quick database update. Run <span className="font-mono">npm run db:apply-manual</span> once. The totals below already work.
        </p>
      )}

      <div id="z-print" className="rounded-xl overflow-hidden border border-hair shadow-sm" style={{ background: '#fff', color: '#111' }}>
        <div className="px-6 pt-6 pb-4 text-center">
          <p className="text-lg font-bold tracking-tight">{venue.name}</p>
          {p?.registeredName && p.registeredName.trim() !== venue.name.trim() && <p className="text-[12px]" style={{ color: '#374151' }}>{p.registeredName}</p>}
          {p?.address && <p className="text-[11px] mt-0.5" style={{ color: '#6b7280' }}>{p.address}</p>}
          {p?.tin && <p className="text-[11px] tabular mt-0.5" style={{ color: '#6b7280' }}>{venue.vatRegistered ? 'VAT Reg TIN' : 'Non-VAT Reg TIN'} {p.tin}</p>}
          {p?.ptuNumber && <p className="text-[11px] tabular" style={{ color: '#6b7280' }}>PTU No. {p.ptuNumber}</p>}
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] mt-3">{title}</p>
          {isX && <p className="text-[11px]" style={{ color: '#6b7280' }}>Day still open · as of {printedAt}</p>}
          <p className="text-[12px] mt-0.5" style={{ color: '#374151' }}>{longDate}</p>
        </div>

        <Block title="Receipts">
          {z.receipts && z.receipts.count > 0 ? (
            <>
              <Row label="Beginning no." value={formatReceiptNo(z.receipts.first)} />
              <Row label="Ending no." value={formatReceiptNo(z.receipts.last)} />
              <Row label="Receipts issued" value={String(z.receipts.count)} />
            </>
          ) : (
            <Row label={z.receipts ? 'No numbered receipts this day' : 'Not numbered yet'} value="—" muted />
          )}
        </Block>

        <Block title="Sales">
          <Row label="Gross sales" value={formatCurrency(z.sales.gross)} />
          <Row label={`Less voids${z.voids?.count ? ` (${z.voids.count})` : ''}`} value={z.voids?.total ? `−${formatCurrency(z.voids.total)}` : formatCurrency(0)} muted />
          <Row label="Net sales" value={formatCurrency(z.sales.net)} strong />
          <Row label="Transactions" value={String(z.sales.count)} muted />
          {venue.vatRegistered ? (
            <>
              <Row label="VATable sales" value={formatCurrency(z.vat.vatable)} muted />
              <Row label="VAT (12%)" value={formatCurrency(z.vat.vat)} muted />
              {z.vat.exempt > 0 && <Row label="VAT-exempt sales" value={formatCurrency(z.vat.exempt)} muted />}
            </>
          ) : (
            <Row label="Non-VAT sales" value={formatCurrency(z.vat.nonVat)} muted />
          )}
        </Block>

        {adj && (adj.senior.count + adj.pwd.count + adj.regular.count + adj.service.count) > 0 && (
          <Block title="Discounts and charges">
            {adj.senior.count > 0 && (
              <Row label={`Senior citizen (${adj.senior.count})`} value={`−${formatCurrency(adj.senior.total)}`} />
            )}
            {adj.pwd.count > 0 && (
              <Row label={`PWD (${adj.pwd.count})`} value={`−${formatCurrency(adj.pwd.total)}`} />
            )}
            {venue.vatRegistered && adj.senior.vatRemoved + adj.pwd.vatRemoved > 0 && (
              <Row label="of which VAT removed" value={formatCurrency(adj.senior.vatRemoved + adj.pwd.vatRemoved)} muted />
            )}
            {adj.regular.count > 0 && (
              <Row label={`Other discounts (${adj.regular.count})`} value={`−${formatCurrency(adj.regular.total)}`} />
            )}
            {adj.service.count > 0 && (
              <Row label={`Service charge (${adj.service.count})`} value={formatCurrency(adj.service.total)} />
            )}
          </Block>
        )}

        {z.byChannel.length > 0 && (
          <Block title="By channel">
            {z.byChannel.map(c => (
              <Row key={c.channel} label={`${CHANNEL[c.channel] ?? c.channel} (${c.count})`} value={formatCurrency(c.total)} />
            ))}
          </Block>
        )}

        <Block title="Payments received">
          {z.payments === null ? (
            <Row label="Methods are saved after the database update" value="—" muted />
          ) : methods.length === 0 ? (
            <Row label="No payments this day" value={formatCurrency(0)} muted />
          ) : (
            <>
              {methods.map(m => <Row key={m} label={PAYMENT_LABEL[m]} value={formatCurrency(z.payments![m])} />)}
              <Row label="Total received" value={formatCurrency(paidTotal)} strong />
            </>
          )}
          {z.unpaid.count > 0 && (
            <Row label={`Still unpaid (${z.unpaid.count} tab${z.unpaid.count === 1 ? '' : 's'})`} value={formatCurrency(z.unpaid.total)} muted />
          )}
        </Block>

        <Block title="Cash drawer">
          {drawer && z.close ? (
            <>
              <Row label="Opening float" value={formatCurrency(z.close.openingFloat)} muted />
              <Row label="Expected" value={formatCurrency(drawer.expected)} />
              <Row label="Counted" value={formatCurrency(z.close.countedCash)} />
              <Row
                label={drawer.status === 'balanced' ? 'Balanced' : drawer.status === 'over' ? 'Over' : 'Short'}
                value={formatCurrency(Math.abs(drawer.difference))}
                strong
              />
            </>
          ) : (
            <Row label="Not counted yet" value="—" muted />
          )}
        </Block>

        <Block title="Accumulated grand total">
          <Row label="Beginning" value={formatCurrency(z.grandTotal.beginning)} />
          <Row label="Ending" value={formatCurrency(z.grandTotal.ending)} strong />
        </Block>

        <div className="px-6 pt-3 pb-6 text-center space-y-0.5" style={{ borderTop: '1px dashed #d1d5db' }}>
          <p className="text-[11px]" style={{ color: '#6b7280' }}>Printed {printedAt}{dbUser.fullName ? ` by ${dbUser.fullName}` : ''}</p>
          {receiptTitle(p).notInvoice && (
            <p className="text-[10px]" style={{ color: '#9ca3af' }}>For your own records. Not a BIR-accredited machine reading.</p>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-ink-4 print:hidden">
        <Link href="/close-day" className="hover:text-accent transition-colors">← Back to Close Day</Link>
      </p>
    </div>
  )
}
