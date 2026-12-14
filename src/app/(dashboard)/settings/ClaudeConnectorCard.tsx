'use client'

import { useState, useTransition } from 'react'
import type { Connection, RecentCall } from '@/lib/mcp/store'
import { createClaudeToken, revokeClaudeConnection } from './connector-actions'

const FIELD = 'w-full px-3 py-2.5 rounded-lg bg-canvas border border-hair text-ink text-sm placeholder:text-ink-4 focus:outline-none focus:border-accent transition-colors'
const LABEL = 'text-xs font-medium text-ink-3 uppercase tracking-wider'

const TOOL_LABEL: Record<string, string> = {
  list_venues: 'Listed businesses',
  get_sales_summary: 'Sales summary',
  get_daily_sales: 'Daily sales',
  get_top_dishes: 'Top dishes',
  get_profit_summary: 'Profit summary',
  get_expenses: 'Expenses',
  get_menu: 'Menu and food cost',
  get_stock_alerts: 'Low stock',
  get_z_reading: 'Z-reading',
  get_day_closes: 'Day closes',
  get_open_orders: 'Open orders',
  get_waste: 'Waste',
}

function when(iso: string | null): string {
  if (!iso) return 'Never'
  return new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { /* clipboard blocked */ }
  }
  return (
    <div className="flex items-stretch gap-2">
      <code className="flex-1 min-w-0 truncate text-[12px] font-mono text-ink-2 bg-surface-2 rounded-lg px-3 py-2.5" title={value}>{value}</code>
      <button type="button" onClick={copy} aria-label={`Copy ${label}`} className="shrink-0 px-3 rounded-lg text-xs border border-hair text-ink-2 hover:bg-surface transition-colors">
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

/**
 * Owner-only card for connecting Claude to Tenda Pro over MCP.
 * `data` is null until the database update that adds the connector tables runs.
 */
export default function ClaudeConnectorCard({ serverUrl, pro, data }: {
  serverUrl: string
  pro: boolean
  data: { connections: Connection[]; recent: RecentCall[] } | null
}) {
  const [name, setName] = useState('')
  const [newToken, setNewToken] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [confirming, setConfirming] = useState<string | null>(null)

  function makeToken(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    start(async () => {
      const res = await createClaudeToken({ name })
      if (res.error) { setError(res.error); return }
      setNewToken(res.token ?? null)
      setName('')
    })
  }

  function revoke(id: string) {
    setError('')
    start(async () => {
      const res = await revokeClaudeConnection({ id })
      if (res.error) setError(res.error)
      setConfirming(null)
    })
  }

  return (
    <section className="card-enter card-d1 glass card-glow lift rounded-xl p-6 space-y-5">
      <div className="flex items-center gap-2.5">
        <div className="w-6 h-6 rounded-md bg-accent-dim flex items-center justify-center shrink-0 text-accent">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M6 1.2v2.2M6 8.6v2.2M1.2 6h2.2M8.6 6h2.2M2.6 2.6l1.5 1.5M7.9 7.9l1.5 1.5M2.6 9.4l1.5-1.5M7.9 4.1l1.5-1.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/>
          </svg>
        </div>
        <div>
          <h2 className="text-[13px] font-semibold text-ink">Claude connector</h2>
          <p className="text-xs text-ink-4 mt-0.5">Ask Claude about your sales, costs and stock. Read only: it can&apos;t change anything.</p>
        </div>
      </div>

      {!pro ? (
        <p className="rounded-lg border border-hair bg-canvas/60 px-3 py-2.5 text-xs text-ink-3 leading-relaxed">
          Connecting Claude is part of Tenda Pro. Upgrade or renew above to turn it on.
        </p>
      ) : !data ? (
        <p className="rounded-lg border border-warn/30 bg-warn/5 px-3 py-2.5 text-xs text-warn leading-relaxed">
          The connector needs a quick database update. Run <span className="font-mono">npm run db:apply-manual</span> once, then come back here.
        </p>
      ) : (
        <>
          <div className="space-y-2">
            <p className={LABEL}>Server address</p>
            <CopyField value={serverUrl} label="server address" />
            <ol className="text-xs text-ink-3 leading-relaxed list-decimal pl-4 space-y-0.5">
              <li>In Claude, open Settings, then Connectors, and choose Add custom connector.</li>
              <li>Paste this address, then sign in to Tenda Pro and press Allow.</li>
              <li>Ask things like &ldquo;How did we do last week?&rdquo; or &ldquo;Which dishes make the most profit?&rdquo;</li>
            </ol>
          </div>

          <div className="space-y-2">
            <p className={LABEL}>Connected</p>
            {data.connections.length === 0 ? (
              <p className="text-xs text-ink-4">Nothing is connected yet.</p>
            ) : (
              <ul className="divide-y divide-hair rounded-lg border border-hair">
                {data.connections.map(c => (
                  <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-ink truncate">{c.name}</p>
                      <p className="text-[11px] text-ink-4">
                        {c.kind === 'personal' ? `Token ending ${c.hint}` : 'Signed in through Claude'} · last used {when(c.lastUsedAt)}
                      </p>
                    </div>
                    {confirming === c.id ? (
                      <div className="flex gap-1.5 shrink-0">
                        <button type="button" disabled={pending} onClick={() => revoke(c.id)} className="px-2.5 py-1.5 rounded-md text-xs bg-danger text-white disabled:opacity-60">Disconnect</button>
                        <button type="button" onClick={() => setConfirming(null)} className="px-2.5 py-1.5 rounded-md text-xs border border-hair text-ink-3">Keep</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setConfirming(c.id)} className="shrink-0 px-2.5 py-1.5 rounded-md text-xs border border-hair text-ink-3 hover:text-danger hover:border-danger/40 transition-colors">
                        Disconnect
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <details className="group rounded-lg border border-hair">
            <summary className="cursor-pointer list-none px-3 py-2.5 text-xs text-ink-2 flex items-center justify-between">
              For Claude Code and other apps: make an access token
              <span className="text-ink-4 group-open:rotate-180 transition-transform" aria-hidden="true">▾</span>
            </summary>
            <div className="px-3 pb-3 space-y-3">
              {newToken ? (
                <div className="space-y-2">
                  <p className="text-xs text-warn leading-relaxed">Copy this token now. It won&apos;t be shown again, and anyone who has it can read your business data.</p>
                  <CopyField value={newToken} label="access token" />
                  <p className="text-[11px] text-ink-4">In a terminal:</p>
                  <CopyField
                    value={`claude mcp add --transport http tenda-pro ${serverUrl} --header "Authorization: Bearer ${newToken}"`}
                    label="Claude Code command"
                  />
                  <button type="button" onClick={() => setNewToken(null)} className="text-xs text-ink-3 underline underline-offset-2">I&apos;ve saved it</button>
                </div>
              ) : (
                <form onSubmit={makeToken} className="flex gap-2">
                  <label htmlFor="cc-name" className="sr-only">Token name</label>
                  <input id="cc-name" value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="Claude Code on my laptop" className={FIELD} />
                  <button type="submit" disabled={pending || !name.trim()} className="shrink-0 px-4 rounded-lg text-sm btn-primary disabled:opacity-60">Make token</button>
                </form>
              )}
            </div>
          </details>

          {data.recent.length > 0 && (
            <div className="space-y-2">
              <p className={LABEL}>Latest questions</p>
              <ul className="space-y-1">
                {data.recent.map((r, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 text-xs">
                    <span className={r.ok ? 'text-ink-2' : 'text-danger'}>{TOOL_LABEL[r.tool] ?? r.tool}{r.ok ? '' : ' (failed)'}</span>
                    <span className="text-ink-4 shrink-0">{r.connection ?? 'Removed'} · {when(r.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {error && <p className="text-xs text-danger" role="alert">{error}</p>}
    </section>
  )
}
