import { describe, expect, it } from 'vitest'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { config } from './proxy'
import nextConfig from '../next.config'

describe('authentication proxy scope', () => {
  it.each([
    '/landing/screenshots/dashboard.png',
    '/landing/screenshots/close-day.png',
    '/landing.html',
    '/design-tokens.json',
    '/file.svg',
    '/globe.svg',
    '/next.svg',
    '/vercel.svg',
    '/window.svg',
    '/_next/static/chunks/app.js',
    '/_next/image?url=%2Ffile.svg&w=128&q=75',
    '/sw.js',
    '/manifest.json',
    '/api/cron/daily-digest',
    '/api/pwa-icon',
  ])('skips public assets and existing exclusions: %s', (url) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig, url })).toBe(false)
  })

  it.each(['/', '/login', '/signup', '/onboarding', '/dashboard', '/api/sales', '/api/files/private.svg', '/landing-private'])('keeps application routes in scope: %s', (url) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig, url })).toBe(true)
  })

  it('applies security headers independently of the authentication proxy', async () => {
    const rules = await nextConfig.headers?.()
    const rule = rules?.find(({ source }) => source === '/:path*')
    expect(rule?.headers).toEqual(expect.arrayContaining([
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      { key: 'X-DNS-Prefetch-Control', value: 'on' },
    ]))
  })
})
