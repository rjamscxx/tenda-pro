import { randomBytes } from 'node:crypto'
import { and, asc, desc, eq, gt, gte, isNull, lt, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import {
  accounts, mcpOauthClients, mcpOauthCodes, mcpTokens, mcpToolCalls, users, venues,
} from '@/lib/db/schema'
import { isMissingTable } from '@/lib/queries/payments'
import { isPro } from '@/lib/plan'
import { hashSecret, looksLikeSecret, newSecret, pkceMatches, redirectUriMatches, secretHint } from './tokens'
import {
  ACCESS_TOKEN_SECONDS, AUTH_CODE_SECONDS, REFRESH_TOKEN_SECONDS, SCOPE, type Registration,
} from './oauth-params'

/**
 * Database side of the Claude connector: who a token belongs to, rate limits,
 * the call log, OAuth codes and grants, and personal tokens.
 */

export const RATE_PER_MINUTE = 60
export const RATE_PER_DAY = 2000
export const MAX_PERSONAL_TOKENS = 10

type Account = typeof accounts.$inferSelect
type Venue = typeof venues.$inferSelect

export type Authed = {
  ok: true
  tokenId: string
  userId: string
  account: Account
  venues: Venue[]
  pro: boolean
}

export type AuthFailure = { ok: false; reason: 'missing' | 'invalid' | 'not_ready' }

/** Resolves a Bearer token to its owner, or says why it can't be used. */
export async function authenticate(token: string | null, now = new Date()): Promise<Authed | AuthFailure> {
  if (!token) return { ok: false, reason: 'missing' }
  const kind = looksLikeSecret(token, 'tpk') ? 'personal' : looksLikeSecret(token, 'tpa') ? 'oauth' : null
  if (!kind) return { ok: false, reason: 'invalid' }

  let row: typeof mcpTokens.$inferSelect | undefined
  try {
    [row] = await db.select().from(mcpTokens).where(and(
      eq(mcpTokens.tokenHash, hashSecret(token)),
      eq(mcpTokens.kind, kind),
      isNull(mcpTokens.revokedAt),
      or(isNull(mcpTokens.expiresAt), gt(mcpTokens.expiresAt, now)),
    )).limit(1)
  } catch (e) {
    if (isMissingTable(e)) return { ok: false, reason: 'not_ready' }
    throw e
  }
  if (!row) return { ok: false, reason: 'invalid' }

  // The person must still be an owner on the same account. A teammate
  // demoted to staff, or removed, loses access straight away.
  const rows = await db
    .select({ user: users, account: accounts, venue: venues })
    .from(users)
    .innerJoin(accounts, eq(accounts.id, users.accountId))
    .innerJoin(venues, eq(venues.accountId, users.accountId))
    .where(and(eq(users.id, row.userId), eq(users.accountId, row.accountId), eq(users.role, 'owner')))
    .orderBy(asc(venues.createdAt))
  if (rows.length === 0) return { ok: false, reason: 'invalid' }

  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 5 * 60_000) {
    db.update(mcpTokens).set({ lastUsedAt: now }).where(eq(mcpTokens.id, row.id)).catch(() => {})
  }

  return {
    ok: true,
    tokenId: row.id,
    userId: row.userId,
    account: rows[0].account,
    venues: rows.map(r => r.venue),
    pro: isPro(rows[0].account),
  }
}

/** A message when this token or account has made too many calls, else null. */
export async function rateLimited(tokenId: string, accountId: string, now = new Date()): Promise<string | null> {
  const [[perToken], [perAccount]] = await Promise.all([
    db.select({ n: sql<string>`count(*)` }).from(mcpToolCalls)
      .where(and(eq(mcpToolCalls.tokenId, tokenId), gte(mcpToolCalls.createdAt, new Date(now.getTime() - 60_000)))),
    db.select({ n: sql<string>`count(*)` }).from(mcpToolCalls)
      .where(and(eq(mcpToolCalls.accountId, accountId), gte(mcpToolCalls.createdAt, new Date(now.getTime() - 86_400_000)))),
  ])
  if (Number(perToken.n) >= RATE_PER_MINUTE) return `Too many requests: Tenda Pro allows ${RATE_PER_MINUTE} lookups a minute. Wait a minute and try again.`
  if (Number(perAccount.n) >= RATE_PER_DAY) return `This account has reached ${RATE_PER_DAY} lookups in the last 24 hours. Try again later.`
  return null
}

export async function logToolCall(p: {
  tokenId: string; accountId: string; venueId: string | null; tool: string; ok: boolean; error: string | null; durationMs: number
}): Promise<void> {
  try {
    await db.insert(mcpToolCalls).values({
      tokenId: p.tokenId, accountId: p.accountId, venueId: p.venueId, tool: p.tool.slice(0, 64),
      ok: p.ok, error: p.error?.slice(0, 200) ?? null, durationMs: Math.max(0, Math.round(p.durationMs)),
    })
  } catch {
    // The log must never stop the answer.
  }
}

// ── OAuth ────────────────────────────────────────────────────────────────────

export async function registerClient(reg: Registration) {
  const clientId = `tenda_${randomBytes(16).toString('base64url')}`
  const [row] = await db.insert(mcpOauthClients)
    .values({ clientId, clientName: reg.clientName, redirectUris: reg.redirectUris })
    .returning()
  return row
}

export async function getClient(clientId: string | null | undefined) {
  if (!clientId || clientId.length > 100) return null
  try {
    const [row] = await db.select().from(mcpOauthClients).where(eq(mcpOauthClients.clientId, clientId)).limit(1)
    return row ?? null
  } catch (e) {
    if (isMissingTable(e)) return null
    throw e
  }
}

export async function createAuthCode(p: {
  clientId: string; accountId: string; userId: string; redirectUri: string; codeChallenge: string
}): Promise<string> {
  const code = newSecret('tpc')
  await db.insert(mcpOauthCodes).values({
    codeHash: hashSecret(code),
    clientId: p.clientId,
    accountId: p.accountId,
    userId: p.userId,
    redirectUri: p.redirectUri,
    codeChallenge: p.codeChallenge,
    expiresAt: new Date(Date.now() + AUTH_CODE_SECONDS * 1000),
  })
  return code
}

export type TokenResponse = {
  access_token: string
  token_type: 'Bearer'
  expires_in: number
  refresh_token: string
  scope: string
}

export type OAuthError = { error: 'invalid_grant' | 'invalid_request' | 'invalid_client'; error_description: string }

async function issueGrantTokens() {
  const access = newSecret('tpa')
  const refresh = newSecret('tpr')
  const now = Date.now()
  return {
    access, refresh,
    values: {
      tokenHash: hashSecret(access),
      tokenHint: secretHint(access),
      expiresAt: new Date(now + ACCESS_TOKEN_SECONDS * 1000),
      refreshHash: hashSecret(refresh),
      refreshExpiresAt: new Date(now + REFRESH_TOKEN_SECONDS * 1000),
    },
  }
}

function tokenResponse(access: string, refresh: string): TokenResponse {
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TOKEN_SECONDS, refresh_token: refresh, scope: SCOPE }
}

/** authorization_code grant: one use, PKCE checked, then a new connection. */
export async function exchangeCode(p: {
  code: string; clientId: string; redirectUri: string | null; verifier: string
}): Promise<TokenResponse | OAuthError> {
  const invalid = (d: string): OAuthError => ({ error: 'invalid_grant', error_description: d })
  if (!looksLikeSecret(p.code, 'tpc')) return invalid('The code is not valid.')

  // Clear out codes nobody used, then claim this one in a single step so the
  // same code can't be spent twice.
  db.delete(mcpOauthCodes).where(lt(mcpOauthCodes.expiresAt, new Date(Date.now() - 86_400_000))).catch(() => {})
  const [code] = await db.update(mcpOauthCodes)
    .set({ usedAt: new Date() })
    .where(and(
      eq(mcpOauthCodes.codeHash, hashSecret(p.code)),
      isNull(mcpOauthCodes.usedAt),
      gt(mcpOauthCodes.expiresAt, new Date()),
    ))
    .returning()
  if (!code) return invalid('The code has expired or was already used. Connect again.')
  if (code.clientId !== p.clientId) return invalid('The code was issued to another app.')
  if (p.redirectUri && !redirectUriMatches(code.redirectUri, p.redirectUri)) return invalid('redirect_uri does not match.')
  if (!pkceMatches(p.verifier, code.codeChallenge)) return invalid('The PKCE code_verifier does not match.')

  const [owner] = await db.select({ id: users.id }).from(users)
    .where(and(eq(users.id, code.userId), eq(users.accountId, code.accountId), eq(users.role, 'owner'))).limit(1)
  if (!owner) return invalid('Only the business owner can connect Claude.')

  const client = await getClient(code.clientId)
  const t = await issueGrantTokens()
  await db.insert(mcpTokens).values({
    accountId: code.accountId,
    userId: code.userId,
    kind: 'oauth',
    name: client?.clientName ?? 'Claude',
    clientId: code.clientId,
    ...t.values,
  })
  return tokenResponse(t.access, t.refresh)
}

/** refresh_token grant: the old refresh token stops working on every use. */
export async function refreshGrant(p: { refreshToken: string; clientId: string }): Promise<TokenResponse | OAuthError> {
  const invalid = (d: string): OAuthError => ({ error: 'invalid_grant', error_description: d })
  if (!looksLikeSecret(p.refreshToken, 'tpr')) return invalid('The refresh token is not valid.')
  const oldHash = hashSecret(p.refreshToken)
  const t = await issueGrantTokens()

  const [row] = await db.update(mcpTokens)
    .set({ ...t.values, previousRefreshHash: oldHash })
    .where(and(
      eq(mcpTokens.refreshHash, oldHash),
      eq(mcpTokens.kind, 'oauth'),
      eq(mcpTokens.clientId, p.clientId),
      isNull(mcpTokens.revokedAt),
      gt(mcpTokens.refreshExpiresAt, new Date()),
    ))
    .returning({ id: mcpTokens.id })
  if (row) return tokenResponse(t.access, t.refresh)

  // An old refresh token coming back means it may have been copied: end the
  // whole connection so whoever holds it can't keep going.
  await db.update(mcpTokens).set({ revokedAt: new Date() })
    .where(and(eq(mcpTokens.previousRefreshHash, oldHash), isNull(mcpTokens.revokedAt)))
  return invalid('The refresh token has expired or was revoked. Connect again.')
}

// ── Settings: connections and personal tokens ────────────────────────────────

export interface Connection {
  id: string
  kind: 'personal' | 'oauth'
  name: string
  hint: string
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
}

export interface RecentCall {
  tool: string
  ok: boolean
  createdAt: string
  connection: string | null
}

/** Active connections and the latest calls, or null before the database update. */
export async function listConnections(accountId: string): Promise<{ connections: Connection[]; recent: RecentCall[] } | null> {
  try {
    const now = new Date()
    const [rows, calls] = await Promise.all([
      db.select().from(mcpTokens).where(and(
        eq(mcpTokens.accountId, accountId),
        isNull(mcpTokens.revokedAt),
        // An OAuth connection lasts as long as its refresh token.
        or(eq(mcpTokens.kind, 'personal'), gt(mcpTokens.refreshExpiresAt, now)),
      )).orderBy(desc(mcpTokens.createdAt)).limit(50),
      db.select({
        tool: mcpToolCalls.tool, ok: mcpToolCalls.ok, createdAt: mcpToolCalls.createdAt, name: mcpTokens.name,
      }).from(mcpToolCalls)
        .leftJoin(mcpTokens, eq(mcpTokens.id, mcpToolCalls.tokenId))
        .where(eq(mcpToolCalls.accountId, accountId))
        .orderBy(desc(mcpToolCalls.createdAt)).limit(10),
    ])
    return {
      connections: rows.map(r => ({
        id: r.id,
        kind: r.kind,
        name: r.name,
        hint: r.tokenHint,
        createdAt: r.createdAt.toISOString(),
        lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
        expiresAt: r.kind === 'oauth' ? r.refreshExpiresAt?.toISOString() ?? null : r.expiresAt?.toISOString() ?? null,
      })),
      recent: calls.map(c => ({ tool: c.tool, ok: c.ok, createdAt: c.createdAt.toISOString(), connection: c.name })),
    }
  } catch (e) {
    if (isMissingTable(e)) return null
    throw e
  }
}

export async function createPersonalToken(p: { accountId: string; userId: string; name: string }): Promise<{ token: string } | { error: string }> {
  const [{ n }] = await db.select({ n: sql<string>`count(*)` }).from(mcpTokens).where(and(
    eq(mcpTokens.accountId, p.accountId), eq(mcpTokens.kind, 'personal'), isNull(mcpTokens.revokedAt),
  ))
  if (Number(n) >= MAX_PERSONAL_TOKENS) {
    return { error: `You can have up to ${MAX_PERSONAL_TOKENS} access tokens. Revoke one you no longer use first.` }
  }
  const token = newSecret('tpk')
  await db.insert(mcpTokens).values({
    accountId: p.accountId, userId: p.userId, kind: 'personal', name: p.name,
    tokenHash: hashSecret(token), tokenHint: secretHint(token),
  })
  return { token }
}

/** Revokes one connection on this account. Returns its name, or null if there was none to revoke. */
export async function revokeConnection(accountId: string, id: string): Promise<string | null> {
  const rows = await db.update(mcpTokens).set({ revokedAt: new Date() })
    .where(and(eq(mcpTokens.id, id), eq(mcpTokens.accountId, accountId), isNull(mcpTokens.revokedAt)))
    .returning({ name: mcpTokens.name })
  return rows[0]?.name ?? null
}
