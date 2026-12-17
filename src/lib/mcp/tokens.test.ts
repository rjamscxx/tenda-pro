import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bearerToken, hashSecret, isAllowedRedirectUri, looksLikeSecret, newSecret, pkceMatches, redirectUriMatches, secretHint } from './tokens'

describe('secrets', () => {
  it('makes prefixed, random, well-formed secrets', () => {
    const a = newSecret('tpk'), b = newSecret('tpk')
    expect(a).not.toBe(b)
    expect(a.startsWith('tpk_')).toBe(true)
    expect(looksLikeSecret(a)).toBe(true)
    expect(looksLikeSecret(a, 'tpk')).toBe(true)
    expect(looksLikeSecret(a, 'tpa')).toBe(false)
    expect(looksLikeSecret('tpk_short')).toBe(false)
  })
  it('stores only a SHA-256 hash and a short hint', () => {
    const s = newSecret('tpa')
    expect(hashSecret(s)).toMatch(/^[0-9a-f]{64}$/)
    expect(hashSecret(s)).not.toContain(s)
    expect(secretHint(s)).toBe(s.slice(-4))
  })
  it('reads a bearer header', () => {
    expect(bearerToken('Bearer abc')).toBe('abc')
    expect(bearerToken('bearer  abc ')).toBe('abc')
    expect(bearerToken('Basic abc')).toBeNull()
    expect(bearerToken(null)).toBeNull()
  })
})

describe('PKCE', () => {
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  it('accepts the matching verifier only', () => {
    expect(pkceMatches(verifier, challenge)).toBe(true)
    expect(pkceMatches(verifier + 'x', challenge)).toBe(false)
    expect(pkceMatches('', challenge)).toBe(false)
  })
})

describe('redirect addresses', () => {
  it('allows Claude and loopback only', () => {
    expect(isAllowedRedirectUri('https://claude.ai/api/mcp/auth_callback', [])).toBe(true)
    expect(isAllowedRedirectUri('https://claude.com/api/mcp/auth_callback', [])).toBe(true)
    expect(isAllowedRedirectUri('http://localhost:6274/oauth/callback', [])).toBe(true)
    expect(isAllowedRedirectUri('http://127.0.0.1:33418/callback', [])).toBe(true)
    expect(isAllowedRedirectUri('https://evil.example/api/mcp/auth_callback', [])).toBe(false)
    expect(isAllowedRedirectUri('https://claude.ai.evil.example/api/mcp/auth_callback', [])).toBe(false)
    expect(isAllowedRedirectUri('http://claude.ai/api/mcp/auth_callback', [])).toBe(false)
    expect(isAllowedRedirectUri('https://claude.ai/other', [])).toBe(false)
    expect(isAllowedRedirectUri('javascript:alert(1)', [])).toBe(false)
  })
  it('allows extra https hosts from settings', () => {
    expect(isAllowedRedirectUri('https://app.example.com/cb', ['app.example.com'])).toBe(true)
    expect(isAllowedRedirectUri('http://app.example.com/cb', ['app.example.com'])).toBe(false)
  })
  it('matches loopback on any port, everything else exactly', () => {
    expect(redirectUriMatches('http://127.0.0.1/callback', 'http://127.0.0.1:5555/callback')).toBe(true)
    expect(redirectUriMatches('http://127.0.0.1/callback', 'http://127.0.0.1:5555/other')).toBe(false)
    expect(redirectUriMatches('https://claude.ai/api/mcp/auth_callback', 'https://claude.ai/api/mcp/auth_callback')).toBe(true)
    expect(redirectUriMatches('https://claude.ai/api/mcp/auth_callback', 'https://claude.ai/api/mcp/auth_callback?x=1')).toBe(false)
  })
})
