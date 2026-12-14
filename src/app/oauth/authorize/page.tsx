import Link from 'next/link'
import { redirect } from 'next/navigation'
import TendaLogo from '@/components/ui/TendaLogo'
import Wordmark from '@/components/ui/Wordmark'
import { redirectWith } from '@/lib/mcp/oauth-params'
import { approveConnection, denyConnection } from './actions'
import { loadConsent, queryString, type Query } from './shared'

export const metadata = { title: 'Connect Claude — Tenda Pro', robots: { index: false } }
export const dynamic = 'force-dynamic'

const CAN_SEE = [
  'Sales, receipts and payment methods',
  'Menu, food cost and profit per dish',
  'Expenses, waste and profit',
  'Stock levels and low-stock items',
  'Z-readings and cash drawer counts',
  'Open tabs, online orders and the kitchen queue',
]

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh flex items-center justify-center px-4 py-10 relative overflow-hidden" style={{ background: 'var(--gradient-hero)' }}>
      <div
        className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[480px] h-[480px] rounded-full pointer-events-none"
        style={{ background: 'radial-gradient(circle, var(--accent-glow) 0%, transparent 70%)', filter: 'blur(40px)' }}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md glass glow rounded-2xl p-7 sm:p-8 space-y-6">
        <div className="flex items-center gap-2">
          <TendaLogo size={24} variant="badge" />
          <Wordmark className="text-[16px]" />
        </div>
        {children}
      </div>
    </div>
  )
}

function Notice({ title, body, children }: { title: string; body: string; children?: React.ReactNode }) {
  return (
    <Shell>
      <div className="space-y-2">
        <h1 className="text-xl font-semibold text-ink">{title}</h1>
        <p className="text-sm text-ink-3 leading-relaxed">{body}</p>
      </div>
      {children}
    </Shell>
  )
}

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams
  const c = await loadConsent(query)
  const req = c.request

  if (!req.ok) {
    // The return address checked out, so the app can be told what went wrong.
    if (req.redirectUri) redirect(redirectWith(req.redirectUri, { error: req.error, error_description: req.description, state: req.state }))
    return <Notice title="This link can't be used" body={req.description} />
  }

  const qs = queryString(query)
  if (!c.signedIn) redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${qs}`)}`)

  const cancel = (
    <form action={denyConnection}>
      <input type="hidden" name="query" value={qs} />
      <button type="submit" className="w-full px-4 py-2.5 rounded-lg text-sm border border-hair text-ink-2 hover:bg-surface transition-colors">
        Go back to Claude
      </button>
    </form>
  )

  if (!c.dbUser || !c.account || c.venues.length === 0) {
    return (
      <Notice title="Set up your business first" body="This account doesn't have a business in Tenda Pro yet. Finish setting it up, then connect Claude again.">
        <Link href="/onboarding" className="block text-center w-full px-4 py-2.5 btn-primary rounded-lg text-sm">Set up my business</Link>
      </Notice>
    )
  }
  if (c.dbUser.role !== 'owner') {
    return (
      <Notice title="Only the owner can connect Claude" body={`You're signed in as ${c.email}, a team member on this business. Ask the owner to connect Claude from their own login.`}>
        {cancel}
      </Notice>
    )
  }
  if (!c.pro) {
    return (
      <Notice title="Claude is part of Tenda Pro" body="Connecting Claude to your business is a Pro feature. Upgrade or renew under Settings, then connect again.">
        <Link href="/settings" className="block text-center w-full px-4 py-2.5 btn-primary rounded-lg text-sm">Open Settings</Link>
        {cancel}
      </Notice>
    )
  }

  const appName = c.client?.clientName ?? 'An app'
  const returnHost = new URL(req.value.redirectUri).host
  const businesses = c.venues.map(v => v.name).join(', ')

  return (
    <Shell>
      <div className="space-y-2">
        <h1 className="text-xl font-semibold text-ink">Connect Claude to {c.venues.length === 1 ? c.venues[0].name : 'your business'}?</h1>
        <p className="text-sm text-ink-3 leading-relaxed">
          <span className="font-medium text-ink-2">{appName}</span> wants to read your Tenda Pro data so you can ask Claude about your business.
        </p>
      </div>

      <div className="rounded-xl border border-hair bg-canvas/60 p-4 space-y-3">
        <p className="text-xs font-medium text-ink-3 uppercase tracking-wider">It can see</p>
        <ul className="space-y-1.5">
          {CAN_SEE.map(item => (
            <li key={item} className="flex items-start gap-2 text-sm text-ink-2">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="mt-0.5 shrink-0 text-success" aria-hidden="true">
                <path d="M3 7.2l2.6 2.6L11 4.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              {item}
            </li>
          ))}
        </ul>
        <p className="text-xs text-ink-4 leading-relaxed pt-1">
          Read only: it can&apos;t add, change or delete anything. Covers {businesses}. You can disconnect any time in Settings.
        </p>
      </div>

      <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-ink-4">Signed in as</dt><dd className="text-ink-2 truncate">{c.email}</dd>
        <dt className="text-ink-4">Returns to</dt><dd className="text-ink-2 font-mono truncate">{returnHost}</dd>
      </dl>

      <div className="space-y-2.5">
        <form action={approveConnection}>
          <input type="hidden" name="query" value={qs} />
          <button type="submit" className="w-full px-4 py-2.5 btn-primary rounded-lg text-sm font-medium">Allow</button>
        </form>
        {cancel}
      </div>
    </Shell>
  )
}
