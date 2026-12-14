import { describe, expect, it } from 'vitest'
import { checkAuthorizeRequest, checkRegistration, redirectWith } from './oauth-params'

const CB = 'https://claude.ai/api/mcp/auth_callback'
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'

describe('client registration', () => {
  it('accepts a public Claude client', () => {
    const r = checkRegistration({ client_name: 'Claude', redirect_uris: [CB, CB], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] })
    expect(r).toEqual({ ok: true, value: { clientName: 'Claude', redirectUris: [CB] } })
  })
  it('refuses other return addresses, secrets and grants', () => {
    expect(checkRegistration({ redirect_uris: ['https://evil.example/cb'] }).ok).toBe(false)
    expect(checkRegistration({ redirect_uris: [] }).ok).toBe(false)
    expect(checkRegistration({ redirect_uris: [CB], token_endpoint_auth_method: 'client_secret_basic' }).ok).toBe(false)
    expect(checkRegistration({ redirect_uris: [CB], grant_types: ['client_credentials'] }).ok).toBe(false)
    expect(checkRegistration('nope').ok).toBe(false)
  })
  it('cleans the app name', () => {
    const r = checkRegistration({ client_name: 'A\u0000B'.padEnd(200, 'x'), redirect_uris: [CB] })
    expect(r.ok && r.value.clientName.length).toBe(80)
    expect(r.ok && r.value.clientName.startsWith('AB')).toBe(true)
  })
})

describe('authorize request', () => {
  const client = { redirectUris: [CB] }
  const good = { client_id: 'c1', redirect_uri: CB, response_type: 'code', code_challenge: CHALLENGE, code_challenge_method: 'S256', state: 'xyz', scope: 'tenda:read' }

  it('accepts a full PKCE request', () => {
    const r = checkAuthorizeRequest(good, client)
    expect(r.ok).toBe(true)
  })
  it('never sends errors to an unregistered address', () => {
    const r = checkAuthorizeRequest({ ...good, redirect_uri: 'https://evil.example/cb' }, client)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.redirectUri).toBeFalsy()
    const unknown = checkAuthorizeRequest(good, null)
    expect(!unknown.ok && unknown.redirectUri).toBeFalsy()
  })
  it('sends other errors back to Claude with the state', () => {
    const r = checkAuthorizeRequest({ ...good, code_challenge_method: 'plain' }, client)
    expect(r).toMatchObject({ ok: false, redirectUri: CB, state: 'xyz' })
    expect(checkAuthorizeRequest({ ...good, code_challenge: undefined }, client).ok).toBe(false)
    expect(checkAuthorizeRequest({ ...good, scope: 'tenda:write' }, client)).toMatchObject({ ok: false, error: 'invalid_scope' })
    expect(checkAuthorizeRequest({ ...good, response_type: 'token' }, client)).toMatchObject({ ok: false, error: 'unsupported_response_type' })
  })
  it('refuses repeated parameters', () => {
    expect(checkAuthorizeRequest({ ...good, redirect_uri: [CB, 'https://evil.example/cb'] }, client).ok).toBe(false)
  })
  it('adds the code to the return address', () => {
    expect(redirectWith(CB, { code: 'abc', state: 'x y', error: null })).toBe(`${CB}?code=abc&state=x+y`)
  })
})
