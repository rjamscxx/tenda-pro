import { describe, expect, it } from 'vitest'
import { routeAccess, safeNextPath } from './route-access'

describe('routeAccess', () => {
  it.each(['/login', '/signup'])('sign-in pages are guest-only: %s', (p) => {
    expect(routeAccess(p)).toBe('guest')
  })

  it.each([
    '/', '/auth/confirm', '/forgot-password', '/reset-password', '/legal/terms', '/legal/privacy',
    '/m/2b9c5f0e-1111-4222-8333-444455556666', '/api/paymongo/webhook', '/api/health',
    '/robots.txt', '/sitemap.xml', '/icon.svg', '/manifest.webmanifest', '/opengraph-image', '/twitter-image',
  ])('public pages stay open: %s', (p) => {
    expect(routeAccess(p)).toBe('open')
  })

  it.each([
    '/dashboard', '/pos', '/settings', '/team', '/onboarding', '/menu', '/members',
    '/api/ai/chat', '/api/paymongo/checkout', '/api/upload-receipt', '/api/subscription-request',
  ])('app pages and APIs need a login: %s', (p) => {
    expect(routeAccess(p)).toBe('private')
  })

  it.each([
    '/api/mcp', '/api/oauth/token', '/api/oauth/register', '/oauth/authorize',
    '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource/api/mcp',
  ])('Claude connector paths check their own sign-in: %s', (p) => {
    expect(routeAccess(p)).toBe('open')
  })

  it('does not open look-alikes of the connector paths', () => {
    expect(routeAccess('/api/mcpx')).toBe('private')
    expect(routeAccess('/oauthx')).toBe('private')
  })

  it('keeps an OAuth consent link as a same-site next path', () => {
    const next = '/oauth/authorize?client_id=tenda_abc&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&state=x'
    expect(safeNextPath(next)).toBe(next)
  })

  it('matches whole path segments only', () => {
    expect(routeAccess('/menu')).toBe('private')     // not the public /m
    expect(routeAccess('/login-help')).toBe('private') // not /login
    expect(routeAccess('/legalese')).toBe('private')
  })

  it('does not open API paths that look like files', () => {
    expect(routeAccess('/api/files/private.svg')).toBe('private')
  })
})

describe('safeNextPath', () => {
  it.each(['/dashboard', '/onboarding', '/reset-password', '/settings?tab=plan'])('keeps same-site paths: %s', (p) => {
    expect(safeNextPath(p)).toBe(p)
  })
  it.each([null, '', 'dashboard', '//evil.com', '/\\evil.com', '@evil.com', '/@evil.com', 'https://evil.com', '/ x'])(
    'falls back for anything else: %s', (p) => {
      expect(safeNextPath(p)).toBe('/dashboard')
    })
})
