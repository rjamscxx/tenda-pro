'use server'

import { redirect } from 'next/navigation'
import { createAuthCode } from '@/lib/mcp/store'
import { redirectWith } from '@/lib/mcp/oauth-params'
import { writeAudit } from '@/lib/audit'
import { loadConsent, queryString, type Query } from './shared'

function queryFrom(form: FormData): Query {
  const raw = form.get('query')
  const out: Query = {}
  if (typeof raw !== 'string' || raw.length > 4000) return out
  for (const [k, v] of new URLSearchParams(raw)) out[k] = v
  return out
}

/** Allow: everything is checked again, then a one-time code goes back to Claude. */
export async function approveConnection(form: FormData) {
  const query = queryFrom(form)
  const page = `/oauth/authorize?${queryString(query)}`
  const c = await loadConsent(query)
  if (!c.request.ok) redirect(page)
  const req = c.request.value
  if (!c.signedIn) redirect(`/login?next=${encodeURIComponent(page)}`)
  if (!c.dbUser || !c.account || c.dbUser.role !== 'owner' || !c.pro) {
    redirect(redirectWith(req.redirectUri, { error: 'access_denied', error_description: 'Only the owner of a Tenda Pro account on the Pro plan can connect.', state: req.state }))
  }

  const code = await createAuthCode({
    clientId: req.clientId,
    accountId: c.account.id,
    userId: c.dbUser.id,
    redirectUri: req.redirectUri,
    codeChallenge: req.codeChallenge,
  })
  if (c.venues[0]) {
    await writeAudit({
      venueId: c.venues[0].id, userId: c.dbUser.id, action: 'claude.connected', tableName: 'mcp_tokens',
      recordId: c.dbUser.id, newData: { app: c.client?.clientName ?? null, returnTo: new URL(req.redirectUri).host },
    })
  }
  redirect(redirectWith(req.redirectUri, { code, state: req.state }))
}

/** Cancel: Claude is told the owner said no. */
export async function denyConnection(form: FormData) {
  const c = await loadConsent(queryFrom(form))
  if (!c.request.ok) redirect('/dashboard')
  redirect(redirectWith(c.request.value.redirectUri, { error: 'access_denied', state: c.request.value.state }))
}
