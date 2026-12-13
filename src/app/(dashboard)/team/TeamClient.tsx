'use client'

import { useState, useTransition } from 'react'
import { inviteStaff, revokeInvite, removeStaff } from './actions'
import Modal from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { formatDate } from '@/lib/utils'

interface Member { id: string; fullName: string | null; email: string | null; role: 'owner' | 'staff'; since: string }
interface Invite { id: string; email: string; fullName: string | null; sentAt: string; link: string }

interface Props {
  meId: string
  members: Member[]
  invites: Invite[]
  invitesReady: boolean
  emailReady: boolean
}

function initials(name: string | null, email: string | null) {
  const src = (name || email || '?').trim()
  const parts = src.split(/[\s@.]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}

export default function TeamClient({ meId, members, invites, invitesReady, emailReady }: Props) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [error, setError] = useState('')
  const [sentLink, setSentLink] = useState<{ link: string; emailed: boolean } | null>(null)
  const [pending, startTransition] = useTransition()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<Member | null>(null)

  const staff = members.filter((m) => m.role === 'staff')

  function openInvite() {
    setEmail(''); setFullName(''); setError(''); setSentLink(null); setOpen(true)
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    startTransition(async () => {
      const res = await inviteStaff({ email, fullName })
      if (res.error) { setError(res.error); return }
      setSentLink({ link: res.link ?? '', emailed: !!res.emailed })
      toast(res.emailed ? 'Invite sent' : 'Invite created')
    })
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link)
      toast('Link copied', 'info')
    } catch {
      toast('Could not copy. Select the link and copy it.', 'info')
    }
  }

  async function revoke(id: string) {
    setBusyId(id)
    const res = await revokeInvite(id)
    setBusyId(null)
    if (res.error) toast(res.error, 'error')
    else toast('Invite cancelled', 'info')
  }

  async function remove(m: Member) {
    setBusyId(m.id)
    const res = await removeStaff(m.id)
    setBusyId(null)
    setConfirmRemove(null)
    if (res.error) toast(res.error, 'error')
    else toast(`${m.fullName || m.email || 'Staff member'} removed`, 'info')
  }

  return (
    <>
      {/* Header */}
      <div className="px-6 py-5 border-b border-hair flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-accent-dim flex items-center justify-center shrink-0 text-accent">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <circle cx="6" cy="5" r="3" stroke="currentColor" strokeWidth="1.4"/>
              <path d="M1 14c0-2.76 2.24-5 5-5s5 2.24 5 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
              <path d="M12.5 5v4M10.5 7h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-semibold text-ink tracking-tight">Team</h1>
            <p className="text-sm text-ink-4 mt-0.5">
              Give your staff their own login. They can ring up sales and run the day, but not see pay, reports or settings.
            </p>
          </div>
        </div>
        <button className="btn-primary px-4 py-2 text-[13px] shrink-0" onClick={openInvite} disabled={!invitesReady}>
          + Invite staff
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-6 space-y-8 max-w-3xl w-full">
        {!invitesReady && (
          <div className="rounded-xl border border-hair bg-surface px-4 py-3 text-sm text-ink-3">
            Staff invites need one database update before they work. Run <code className="text-ink">npm run db:apply-manual</code> once, then reload this page.
          </div>
        )}

        {/* Members */}
        <section className="space-y-3">
          <h2 className="text-[11px] font-semibold text-ink-4 uppercase tracking-widest">
            People with a login · {members.length}
          </h2>
          <ul className="rounded-xl border border-hair bg-surface divide-y divide-[var(--hair)] overflow-hidden">
            {members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                <span className="w-8 h-8 rounded-full bg-accent-dim text-accent text-[11px] font-semibold flex items-center justify-center shrink-0">
                  {initials(m.fullName, m.email)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink truncate">
                    {m.fullName || m.email || 'Unnamed'}{m.id === meId && <span className="text-ink-4 font-normal"> (you)</span>}
                  </p>
                  <p className="text-xs text-ink-4 truncate">{m.email} · since {formatDate(m.since)}</p>
                </div>
                <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${m.role === 'owner' ? 'border-accent text-accent' : 'border-hair text-ink-3'}`}>
                  {m.role === 'owner' ? 'Owner' : 'Staff'}
                </span>
                {m.role === 'staff' && (
                  <button
                    className="text-xs text-ink-4 hover:text-danger transition-colors px-2 py-1 rounded-md"
                    onClick={() => setConfirmRemove(m)}
                    disabled={busyId === m.id}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
          {staff.length === 0 && invitesReady && (
            <p className="text-xs text-ink-4">No staff logins yet. Invite your cashier or kitchen lead to get started.</p>
          )}
        </section>

        {/* Open invites */}
        {invites.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-[11px] font-semibold text-ink-4 uppercase tracking-widest">Waiting to join · {invites.length}</h2>
            <ul className="rounded-xl border border-hair bg-surface divide-y divide-[var(--hair)] overflow-hidden">
              {invites.map((i) => (
                <li key={i.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="w-8 h-8 rounded-full border border-dashed border-hair text-ink-4 text-[11px] font-semibold flex items-center justify-center shrink-0">
                    {initials(i.fullName, i.email)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink truncate">{i.fullName || i.email}</p>
                    <p className="text-xs text-ink-4 truncate">{i.fullName ? `${i.email} · ` : ''}invited {formatDate(i.sentAt)}</p>
                  </div>
                  <button className="text-xs text-ink-2 hover:text-accent transition-colors px-2 py-1 rounded-md" onClick={() => copy(i.link)}>
                    Copy link
                  </button>
                  <button
                    className="text-xs text-ink-4 hover:text-danger transition-colors px-2 py-1 rounded-md"
                    onClick={() => revoke(i.id)}
                    disabled={busyId === i.id}
                  >
                    {busyId === i.id ? 'Cancelling…' : 'Cancel'}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* What staff can do */}
        <section className="grid sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-hair bg-surface p-4 space-y-2">
            <p className="text-[11px] font-semibold text-ink-4 uppercase tracking-widest">Staff can</p>
            <ul className="text-sm text-ink-2 space-y-1">
              <li>Ring up sales and see today&apos;s orders</li>
              <li>Log expenses, waste and deliveries</li>
              <li>Adjust stock counts and mark dishes sold out</li>
              <li>Run checklists and the kitchen screen</li>
            </ul>
          </div>
          <div className="rounded-xl border border-hair bg-surface p-4 space-y-2">
            <p className="text-[11px] font-semibold text-ink-4 uppercase tracking-widest">Only you can</p>
            <ul className="text-sm text-ink-2 space-y-1">
              <li>See reports, analytics and profit</li>
              <li>Manage pay, employees and suppliers</li>
              <li>Edit the menu, prices and recipes</li>
              <li>Delete records, close the day and change settings</li>
            </ul>
          </div>
        </section>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Invite staff">
        {sentLink ? (
          <div className="space-y-4">
            <p className="text-sm text-ink-2">
              {sentLink.emailed
                ? `We emailed ${email} a link to sign up. You can also send them this link yourself:`
                : 'Send this link to your staff member. They sign up with the same email, confirm it, then join your business.'}
            </p>
            <div className="flex items-center gap-2">
              <input readOnly value={sentLink.link} onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-surface-2 border border-hair text-xs text-ink" />
              <button className="btn-primary px-3 py-2 text-[12px]" onClick={() => copy(sentLink.link)}>Copy</button>
            </div>
            <button className="text-sm text-ink-3 hover:text-ink transition-colors" onClick={openInvite}>Invite someone else</button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink-3 uppercase tracking-wider" htmlFor="invite-email">Email</label>
              <input id="invite-email" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder="cashier@example.com"
                className="w-full px-3 py-2.5 rounded-lg bg-surface border border-hair text-ink text-sm placeholder:text-ink-4 focus:outline-none focus:border-accent transition-colors" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink-3 uppercase tracking-wider" htmlFor="invite-name">
                Name <span className="text-ink-4 normal-case tracking-normal text-[10px]">(optional)</span>
              </label>
              <input id="invite-name" type="text" maxLength={80} value={fullName} onChange={(e) => setFullName(e.target.value)}
                placeholder="Juan dela Cruz"
                className="w-full px-3 py-2.5 rounded-lg bg-surface border border-hair text-ink text-sm placeholder:text-ink-4 focus:outline-none focus:border-accent transition-colors" />
            </div>
            <p className="text-xs text-ink-4">
              {emailReady ? 'We’ll email them a sign-up link.' : 'You’ll get a link to send them yourself.'} They join after confirming this email.
            </p>
            {error && <p className="text-sm text-danger">{error}</p>}
            <button type="submit" disabled={pending} className="w-full py-2.5 btn-primary rounded-lg text-sm font-semibold disabled:opacity-50">
              {pending ? 'Inviting…' : 'Send invite'}
            </button>
          </form>
        )}
      </Modal>

      <Modal open={!!confirmRemove} onClose={() => setConfirmRemove(null)} title="Remove staff login?" variant="danger">
        {confirmRemove && (
          <div className="space-y-4">
            <p className="text-sm text-ink-2">
              {confirmRemove.fullName || confirmRemove.email} will lose access to this business right away. Their past sales and records stay.
            </p>
            <div className="flex justify-end gap-2">
              <button className="px-4 py-2 text-[13px] text-ink-3 hover:text-ink rounded-lg" onClick={() => setConfirmRemove(null)}>Keep</button>
              <button className="px-4 py-2 text-[13px] rounded-lg bg-danger text-white font-medium disabled:opacity-50"
                onClick={() => remove(confirmRemove)} disabled={busyId === confirmRemove.id}>
                {busyId === confirmRemove.id ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
