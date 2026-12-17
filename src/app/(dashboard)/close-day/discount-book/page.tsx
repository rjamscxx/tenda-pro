import { redirect } from 'next/navigation'
import { requireVenue } from '@/lib/queries/auth'
import { canSeeFinancials } from '@/lib/permissions'
import { getBusinessProfile } from '@/lib/queries/receipts'
import { bookTotals, getDiscountBook, type DiscountBookTotals } from '@/lib/queries/discountBook'
import { parseExportRange } from '@/lib/exportRange'
import { zonedParts } from '@/lib/tz'
import { formatCurrencyExact as money } from '@/lib/utils'
import { formatReceiptNo } from '@/lib/receipts'
import BookTools from './BookTools'

export const metadata = { title: 'Senior and PWD sales book — Tenda Pro' }
export const dynamic = 'force-dynamic'

const KIND = { senior: 'Senior', pwd: 'PWD' } as const

/**
 * The month's senior citizen and PWD sales, one line each, the way a
 * discount sales book is kept for the BIR and the LGU. Owner only, because it
 * holds customers' ID numbers.
 */
export default async function DiscountBookPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { venue, dbUser } = await requireVenue()
  if (!canSeeFinancials(dbUser)) redirect('/close-day')

  const tz = venue.timezone
  const now = zonedParts(new Date(), tz)
  const thisMonth = `${now.year}-${String(now.month + 1).padStart(2, '0')}`
  const asked = (await searchParams).month
  const month = asked && /^\d{4}-\d{2}$/.test(asked) && asked <= thisMonth ? asked : thisMonth
  const range = parseExportRange({ month }, tz)
  if ('error' in range) redirect('/close-day/discount-book')

  const [rows, profile] = await Promise.all([
    getDiscountBook(venue.id, range.start, range.end),
    getBusinessProfile(venue.id),
  ])
  const totals = bookTotals(rows ?? [])
  const monthLabel = new Date(`${month}-15T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: tz, month: 'long', year: 'numeric' })
  const vat = venue.vatRegistered
  // Show the VAT columns whenever a sale this month had VAT taken off, even if
  // the venue has since switched to non-VAT, so each row still adds up.
  const showVat = vat || totals.all.vatRemoved > 0 || totals.all.vatExemptSales > 0

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto w-full space-y-4">
      <style>{`
        @media print {
          * { visibility: hidden !important; animation: none !important; transition: none !important; }
          #book-print, #book-print * {
            visibility: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #book-print {
            position: absolute !important; top: 0 !important; left: 0 !important; right: 0 !important;
            box-shadow: none !important; border: 0 !important; border-radius: 0 !important;
          }
          @page { size: landscape; margin: 10mm; }
        }
      `}</style>

      <div className="glass rounded-xl px-5 py-4 flex items-center gap-3 flex-wrap print:hidden">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-accent">Close of day</p>
          <h1 className="text-xl font-semibold text-ink tracking-tight">Senior and PWD sales book</h1>
          <p className="text-sm text-ink-3 mt-0.5">Every senior citizen and PWD discount for the month, with the ID used.</p>
        </div>
        <BookTools month={month} thisMonth={thisMonth} />
      </div>

      {rows === null && (
        <p className="rounded-lg border border-warn/30 bg-warn/5 px-3 py-2.5 text-xs text-warn leading-relaxed print:hidden">
          Senior and PWD discounts start after a quick database update. Run <span className="font-mono">npm run db:apply-manual</span> once.
        </p>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 print:hidden">
        <Stat label="Senior sales" value={String(totals.senior.count)} sub={money(totals.senior.discount + totals.senior.vatRemoved) + ' off'} />
        <Stat label="PWD sales" value={String(totals.pwd.count)} sub={money(totals.pwd.discount + totals.pwd.vatRemoved) + ' off'} />
        <Stat label="20% discounts" value={money(totals.all.discount)} />
        <Stat label={vat ? 'VAT-exempt sales' : 'Collected'} value={money(vat ? totals.all.vatExemptSales : totals.all.net)} />
      </div>

      <div id="book-print" className="rounded-xl overflow-hidden border border-hair shadow-sm" style={{ background: '#fff', color: '#111' }}>
        <div className="px-6 pt-5 pb-4">
          <p className="text-base font-bold tracking-tight">{venue.name}</p>
          {profile?.registeredName && profile.registeredName.trim() !== venue.name.trim() && <p className="text-[12px]" style={{ color: '#374151' }}>{profile.registeredName}</p>}
          {profile?.address && <p className="text-[11px]" style={{ color: '#6b7280' }}>{profile.address}</p>}
          {profile?.tin && <p className="text-[11px] tabular" style={{ color: '#6b7280' }}>{vat ? 'VAT Reg TIN' : 'Non-VAT Reg TIN'} {profile.tin}</p>}
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] mt-3">Senior citizen and PWD sales book</p>
          <p className="text-[12px]" style={{ color: '#374151' }}>{monthLabel}</p>
        </div>

        {rows && rows.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px] tabular">
              <thead>
                <tr style={{ color: '#6b7280', borderTop: '1px solid #e5e7eb', borderBottom: '1px solid #e5e7eb' }}>
                  <Th>Date</Th><Th>Receipt</Th><Th>Type</Th><Th>Name</Th><Th>ID no.</Th>
                  <Th right>Gross</Th>
                  {showVat && <Th right>VAT-exempt</Th>}
                  {showVat && <Th right>VAT removed</Th>}
                  <Th right>20% discount</Th><Th right>Paid</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.saleId} style={{ borderBottom: '1px solid #f3f4f6' }}>
                    <Td>{r.soldAt.toLocaleString('en-PH', { timeZone: tz, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</Td>
                    <Td>{r.receiptNo ? formatReceiptNo(r.receiptNo) : '—'}</Td>
                    <Td>{KIND[r.kind]}{r.diners > 1 ? ` (${r.qualified} of ${r.diners})` : ''}</Td>
                    <Td>{r.holderName}</Td>
                    <Td mono>{r.holderIdNumber}</Td>
                    <Td right>{money(r.gross)}</Td>
                    {showVat && <Td right>{money(r.vatExemptSales)}</Td>}
                    {showVat && <Td right>{money(r.vatRemoved)}</Td>}
                    <Td right>{money(r.discount)}</Td>
                    <Td right strong>{money(r.net)}</Td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {(['senior', 'pwd'] as const).filter(k => totals[k].count > 0).map(k => (
                  <TotalRow key={k} label={`${KIND[k]} total (${totals[k].count})`} t={totals[k]} vat={showVat} />
                ))}
                <TotalRow label={`Month total (${totals.all.count})`} t={totals.all} vat={showVat} strong />
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="px-6 py-8 text-center text-[13px]" style={{ color: '#6b7280', borderTop: '1px solid #e5e7eb' }}>
            No senior citizen or PWD sales in {monthLabel}.
          </p>
        )}
        <p className="px-6 py-3 text-[10px]" style={{ color: '#9ca3af', borderTop: '1px dashed #d1d5db' }}>
          Printed {new Date().toLocaleString('en-PH', { timeZone: tz, month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}. Keep with the month&apos;s receipts.
        </p>
      </div>
    </div>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="glass rounded-xl px-4 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-4">{label}</p>
      <p className="text-lg font-semibold text-ink tabular mt-0.5">{value}</p>
      {sub && <p className="text-xs text-ink-4 tabular">{sub}</p>}
    </div>
  )
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return <th className={`px-3 py-2 font-semibold text-[10px] uppercase tracking-wider whitespace-nowrap ${right ? 'text-right' : 'text-left'}`}>{children}</th>
}

function Td({ children, right, strong, mono }: { children: React.ReactNode; right?: boolean; strong?: boolean; mono?: boolean }) {
  return <td className={`px-3 py-2 whitespace-nowrap ${right ? 'text-right' : ''} ${strong ? 'font-semibold' : ''} ${mono ? 'font-mono text-[11px]' : ''}`}>{children}</td>
}

function TotalRow({ label, t, vat, strong }: { label: string; t: DiscountBookTotals; vat: boolean; strong?: boolean }) {
  return (
    <tr style={{ borderTop: strong ? '1px solid #111' : '1px solid #e5e7eb' }} className={strong ? 'font-semibold' : ''}>
      <td className="px-3 py-2" colSpan={5}>{label}</td>
      <td className="px-3 py-2 text-right whitespace-nowrap">{money(t.gross)}</td>
      {vat && <td className="px-3 py-2 text-right whitespace-nowrap">{money(t.vatExemptSales)}</td>}
      {vat && <td className="px-3 py-2 text-right whitespace-nowrap">{money(t.vatRemoved)}</td>}
      <td className="px-3 py-2 text-right whitespace-nowrap">{money(t.discount)}</td>
      <td className="px-3 py-2 text-right whitespace-nowrap">{money(t.net)}</td>
    </tr>
  )
}
