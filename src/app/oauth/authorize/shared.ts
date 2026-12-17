import { and, asc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { accounts, users, venues } from '@/lib/db/schema'
import { createClient } from '@/lib/supabase/server'
import { getClient } from '@/lib/mcp/store'
import { checkAuthorizeRequest } from '@/lib/mcp/oauth-params'
import { isPro } from '@/lib/plan'

export type Query = Record<string, string | string[] | undefined>

/**
 * Everything the consent page and its buttons need, checked the same way
 * both times: the app and its return address, the signed-in person, whether
 * they own the business, and whether the account is on Pro.
 */
export async function loadConsent(query: Query) {
  const client = await getClient(typeof query.client_id === 'string' ? query.client_id : null)
  const request = checkAuthorizeRequest(query, client)

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { request, client, signedIn: false as const }

  const rows = await db
    .select({ dbUser: users, account: accounts, venue: venues })
    .from(users)
    .innerJoin(accounts, eq(accounts.id, users.accountId))
    .innerJoin(venues, eq(venues.accountId, users.accountId))
    .where(and(eq(users.id, user.id)))
    .orderBy(asc(venues.createdAt))

  return {
    request,
    client,
    signedIn: true as const,
    email: user.email ?? '',
    dbUser: rows[0]?.dbUser ?? null,
    account: rows[0]?.account ?? null,
    venues: rows.map(r => r.venue),
    pro: rows[0] ? isPro(rows[0].account) : false,
  }
}

export function queryString(query: Query): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (typeof v === 'string') qs.set(k, v)
  }
  return qs.toString()
}
