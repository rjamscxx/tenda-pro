import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Secrets for the Claude connector. Every token is 32 random bytes with a
 * short prefix that says what it is, so a leaked one is easy to recognise:
 *   tpk_  personal access token, made in Settings
 *   tpa_  OAuth access token (1 hour)
 *   tpr_  OAuth refresh token (30 days, replaced on every use)
 *   tpc_  OAuth authorization code (10 minutes, one use)
 * Only the SHA-256 of a token is stored.
 */
export type TokenPrefix = 'tpk' | 'tpa' | 'tpr' | 'tpc'

export function newSecret(prefix: TokenPrefix): string {
  return `${prefix}_${randomBytes(32).toString('base64url')}`
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex')
}

/** Last four characters, shown in Settings so the owner can tell tokens apart. */
export function secretHint(secret: string): string {
  return secret.slice(-4)
}

const SECRET_SHAPE = /^tp[kartc]_[A-Za-z0-9_-]{43}$/

export function looksLikeSecret(value: string, prefix?: TokenPrefix): boolean {
  if (!SECRET_SHAPE.test(value)) return false
  return prefix ? value.startsWith(`${prefix}_`) : true
}

/** The token from an "Authorization: Bearer ..." header, or null. */
export function bearerToken(header: string | null): string | null {
  if (!header) return null
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header)
  return m ? m[1] : null
}

/**
 * PKCE (RFC 7636), S256 only: the code verifier, hashed and base64url'd,
 * must equal the challenge sent when the sign-in started.
 */
export function pkceMatches(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return false
  const computed = Buffer.from(createHash('sha256').update(verifier, 'ascii').digest('base64url'))
  const expected = Buffer.from(challenge)
  return computed.length === expected.length && timingSafeEqual(computed, expected)
}

// Where Claude sends the owner back after Allow. Only Claude's own callback
// pages and apps on the owner's own computer (Claude Code) are accepted, so a
// look-alike app can't collect a code. More hosts can be allowed with
// MCP_EXTRA_REDIRECT_HOSTS (comma separated, https only).
const CLAUDE_CALLBACKS = new Set([
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
])

export function isAllowedRedirectUri(uri: string, extraHosts: string[] = extraRedirectHosts()): boolean {
  if (uri.length > 500) return false
  let url: URL
  try { url = new URL(uri) } catch { return false }
  if (url.username || url.password || url.hash) return false
  if (CLAUDE_CALLBACKS.has(`${url.origin}${url.pathname}`) && !url.search) return true
  if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')) {
    return true
  }
  if (url.protocol === 'https:' && extraHosts.includes(url.hostname.toLowerCase())) return true
  return false
}

function extraRedirectHosts(): string[] {
  return (process.env.MCP_EXTRA_REDIRECT_HOSTS ?? '')
    .split(',').map(h => h.trim().toLowerCase()).filter(Boolean)
}

/**
 * Loopback redirects may use any port (RFC 8252 §7.3), so the registered URI
 * and the one sent at sign-in match when they differ only by port. Anything
 * else must match exactly.
 */
export function redirectUriMatches(registered: string, sent: string): boolean {
  if (registered === sent) return true
  try {
    const a = new URL(registered)
    const b = new URL(sent)
    const loopback = (u: URL) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
    return loopback(a) && loopback(b) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search
  } catch {
    return false
  }
}
