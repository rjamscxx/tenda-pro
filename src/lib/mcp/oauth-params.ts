import { isAllowedRedirectUri, redirectUriMatches } from './tokens'

/**
 * Checks for the OAuth requests Claude makes, kept free of database code so
 * they can be tested on their own.
 */

export const ACCESS_TOKEN_SECONDS = 60 * 60            // 1 hour
export const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60 // 30 days, renewed on every refresh
export const AUTH_CODE_SECONDS = 10 * 60               // 10 minutes
export const SCOPE = 'tenda:read'

export interface Registration {
  clientName: string
  redirectUris: string[]
}

/** Dynamic client registration (RFC 7591), public clients only. */
export function checkRegistration(body: unknown): { ok: true; value: Registration } | { ok: false; error: string; description: string } {
  const bad = (description: string, error = 'invalid_client_metadata') => ({ ok: false as const, error, description })
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return bad('Send the client details as a JSON object.')
  const b = body as Record<string, unknown>

  const uris = b.redirect_uris
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 5 || !uris.every(u => typeof u === 'string')) {
    return bad('redirect_uris must list 1 to 5 addresses.', 'invalid_redirect_uri')
  }
  const notAllowed = (uris as string[]).find(u => !isAllowedRedirectUri(u))
  if (notAllowed) return bad(`This redirect address is not allowed: ${notAllowed.slice(0, 200)}`, 'invalid_redirect_uri')

  const method = b.token_endpoint_auth_method
  if (method !== undefined && method !== 'none') {
    return bad('Only public clients are supported: set token_endpoint_auth_method to "none".')
  }
  const grants = b.grant_types
  if (grants !== undefined && (!Array.isArray(grants) || !grants.every(g => g === 'authorization_code' || g === 'refresh_token'))) {
    return bad('Only the authorization_code and refresh_token grants are supported.')
  }
  const responses = b.response_types
  if (responses !== undefined && (!Array.isArray(responses) || !responses.every(r => r === 'code'))) {
    return bad('Only the "code" response type is supported.')
  }

  const rawName = typeof b.client_name === 'string' ? b.client_name : ''
  const clientName = rawName.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) || 'MCP client'
  return { ok: true, value: { clientName, redirectUris: [...new Set(uris as string[])] } }
}

export interface AuthorizeRequest {
  clientId: string
  redirectUri: string
  codeChallenge: string
  state: string | null
  scope: string
  resource: string | null
}

type Params = Record<string, string | string[] | undefined>

function one(p: Params, key: string): string | null {
  const v = p[key]
  if (Array.isArray(v)) return v.length === 1 ? v[0] : null
  return typeof v === 'string' ? v : null
}

/**
 * The query on /oauth/authorize. Errors that are safe to send back to the
 * client's redirect address (the client and address checked out) say so; the
 * rest are shown on the page, because the address can't be trusted.
 */
export function checkAuthorizeRequest(
  p: Params,
  client: { redirectUris: string[] } | null,
): { ok: true; value: AuthorizeRequest } | { ok: false; error: string; description: string; redirectUri?: string; state?: string | null } {
  const clientId = one(p, 'client_id')
  if (!clientId || !client) return { ok: false, error: 'invalid_client', description: 'This app is not registered with Tenda Pro. Try connecting again from Claude.' }

  // A repeated redirect_uri is refused rather than read as "not sent".
  if (Array.isArray(p.redirect_uri)) {
    return { ok: false, error: 'invalid_request', description: 'The return address does not match this app. Try connecting again from Claude.' }
  }
  const sent = one(p, 'redirect_uri')
  const redirectUri = sent
    ? client.redirectUris.find(r => redirectUriMatches(r, sent)) ? sent : null
    : client.redirectUris.length === 1 ? client.redirectUris[0] : null
  if (!redirectUri || !isAllowedRedirectUri(redirectUri)) {
    return { ok: false, error: 'invalid_request', description: 'The return address does not match this app. Try connecting again from Claude.' }
  }

  const state = one(p, 'state')
  const back = (error: string, description: string) => ({ ok: false as const, error, description, redirectUri, state })

  if (one(p, 'response_type') !== 'code') return back('unsupported_response_type', 'Only response_type=code is supported.')
  const challenge = one(p, 'code_challenge')
  if (!challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return back('invalid_request', 'A PKCE code_challenge is required.')
  if (one(p, 'code_challenge_method') !== 'S256') return back('invalid_request', 'code_challenge_method must be S256.')
  const scope = one(p, 'scope')
  if (scope && !scope.split(' ').filter(Boolean).every(s => s === SCOPE)) return back('invalid_scope', `The only scope is ${SCOPE}.`)
  if (state !== null && state.length > 500) return back('invalid_request', 'state is too long.')

  return {
    ok: true,
    value: { clientId, redirectUri, codeChallenge: challenge, state, scope: SCOPE, resource: one(p, 'resource') },
  }
}

/** The address to send the browser back to, with the code or the error added. */
export function redirectWith(redirectUri: string, params: Record<string, string | null | undefined>): string {
  const url = new URL(redirectUri)
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, v)
  return url.toString()
}
