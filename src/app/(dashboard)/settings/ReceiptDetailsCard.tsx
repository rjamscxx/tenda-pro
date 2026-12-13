'use client'

import { useState } from 'react'
import { saveBusinessProfile } from './actions'
import type { BusinessProfile } from '@/lib/receipts'

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

const FIELD = 'w-full px-3 py-2.5 rounded-lg bg-canvas border border-hair text-ink text-sm placeholder:text-ink-4 focus:outline-none focus:border-accent transition-colors'
const LABEL = 'text-xs font-medium text-ink-3 uppercase tracking-wider'

/**
 * What prints at the top and bottom of every receipt and on the Z-reading.
 * `ready` is false until the database update that adds receipt numbers runs.
 */
export default function ReceiptDetailsCard({ profile, ready, vatRegistered }: {
  profile: BusinessProfile | null
  ready: boolean
  vatRegistered: boolean
}) {
  const [registeredName, setRegisteredName] = useState(profile?.registeredName ?? '')
  const [tin, setTin]                       = useState(profile?.tin ?? '')
  const [address, setAddress]               = useState(profile?.address ?? '')
  const [ptuNumber, setPtuNumber]           = useState(profile?.ptuNumber ?? '')
  const [receiptFooter, setReceiptFooter]   = useState(profile?.receiptFooter ?? '')
  const [state, setState] = useState<SaveState>('idle')
  const [error, setError] = useState('')

  function edit<T>(set: (v: T) => void) {
    return (v: T) => { set(v); setState('idle') }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setState('saving'); setError('')
    const res = await saveBusinessProfile({ registeredName, tin, address, ptuNumber, receiptFooter })
    if (res.error) { setError(res.error); setState('error'); return }
    setState('saved')
  }

  return (
    <section className="card-enter card-d1 glass card-glow lift rounded-xl p-6 space-y-5">
      <div className="flex items-center gap-2.5">
        <div className="w-6 h-6 rounded-md bg-accent-dim flex items-center justify-center shrink-0 text-accent">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M2.5 1h7v10l-1.2-.9-1.1.9-1.2-.9-1.2.9-1.1-.9-1.2.9V1z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"/>
            <path d="M4.2 4h3.6M4.2 6h3.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/>
          </svg>
        </div>
        <div>
          <h2 className="text-[13px] font-semibold text-ink">Receipts</h2>
          <p className="text-xs text-ink-4 mt-0.5">Printed on every receipt and on the end-of-day Z-reading.</p>
        </div>
      </div>

      {!ready && (
        <p className="rounded-lg border border-warn/30 bg-warn/5 px-3 py-2.5 text-xs text-warn leading-relaxed">
          Receipt numbers and these details need a quick database update. Run <span className="font-mono">npm run db:apply-manual</span> once, then save them here.
        </p>
      )}

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="rd-name" className={LABEL}>Registered name</label>
            <input id="rd-name" value={registeredName} onChange={e => edit(setRegisteredName)(e.target.value)} className={FIELD} placeholder="As on your BIR certificate" maxLength={120} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="rd-tin" className={LABEL}>{vatRegistered ? 'VAT Reg TIN' : 'Non-VAT Reg TIN'}</label>
            <input id="rd-tin" value={tin} onChange={e => edit(setTin)(e.target.value)} inputMode="numeric" className={`${FIELD} tabular`} placeholder="000-000-000-00000" maxLength={30} />
          </div>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rd-address" className={LABEL}>Business address</label>
          <input id="rd-address" value={address} onChange={e => edit(setAddress)(e.target.value)} className={FIELD} placeholder="Street, barangay, city" maxLength={200} />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="rd-ptu" className={LABEL}>BIR PTU number</label>
            <input id="rd-ptu" value={ptuNumber} onChange={e => edit(setPtuNumber)(e.target.value)} className={`${FIELD} tabular`} placeholder="Leave blank if you don't have one" maxLength={40} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="rd-footer" className={LABEL}>Footer line</label>
            <input id="rd-footer" value={receiptFooter} onChange={e => edit(setReceiptFooter)(e.target.value)} className={FIELD} placeholder="Salamat po! Follow us @..." maxLength={200} />
          </div>
        </div>

        <p className="text-[11px] text-ink-4 leading-relaxed">
          {ptuNumber.trim()
            ? 'With a PTU number, receipts print as a Sales Invoice with the number on them.'
            : 'Without a PTU number, receipts print as a Receipt and say they are not an official sales invoice. The BIR issues a PTU when it approves a POS system for invoicing.'}
        </p>

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs">
            {state === 'saved' && <span className="text-success">Saved</span>}
            {state === 'error' && <span className="text-danger">{error}</span>}
          </span>
          <button type="submit" disabled={state === 'saving' || !ready} className="px-4 py-2 btn-primary rounded-lg text-sm disabled:opacity-50">
            {state === 'saving' ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </section>
  )
}
