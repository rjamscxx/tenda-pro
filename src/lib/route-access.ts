/**
 * Who may open a path, decided before any page code runs.
 *
 * - 'guest':   sign-in pages; a signed-in person is sent to the dashboard.
 * - 'open':    anyone, signed in or not (landing, legal, the public order
 *              page, auth callbacks, webhooks, SEO and icon files).
 * - 'private': everything else; a signed-out visitor goes to /login, and a
 *              signed-out API call gets a 401.
 *
 * Paths are matched by whole segment, so '/m' covers '/m/abc' but not '/menu'.
 */
export type RouteAccess = 'guest' | 'open' | 'private'

const GUEST = ['/login', '/signup']

const OPEN = [
  '/auth',              // email confirm and password-reset callbacks
  '/forgot-password',
  '/reset-password',    // arrives with a recovery session, so not 'guest'
  '/legal',
  '/m',                 // public menu and online ordering
  '/landing',
  '/api/paymongo/webhook',
  '/api/health',
  '/api/cron',
  '/api/pwa-icon',
  '/api/mcp',           // Claude connector: checks its own Bearer token
  '/api/oauth',         // Claude connector: OAuth register, token, metadata
  '/oauth',             // consent page; sends a signed-out owner to /login itself
  '/.well-known',       // OAuth discovery documents
  '/opengraph-image',
  '/twitter-image',
]

function under(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(base + '/')
}

export function routeAccess(pathname: string): RouteAccess {
  if (GUEST.some((r) => under(pathname, r))) return 'guest'
  if (pathname === '/') return 'open'
  if (OPEN.some((r) => under(pathname, r))) return 'open'
  // Files such as /robots.txt, /sitemap.xml, /icon.svg and
  // /manifest.webmanifest. No page route here has a dot in its last segment.
  if (!pathname.startsWith('/api/') && /\.[a-z0-9]+$/i.test(pathname)) return 'open'
  return 'private'
}

/**
 * Where to send someone after an email link, kept on this site. Anything that
 * isn't a plain same-site path (a full URL, '//host', '@host', a backslash
 * trick) falls back to the dashboard.
 */
export function safeNextPath(next: string | null | undefined, fallback = '/dashboard'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || /[\\@\s]/.test(next)) return fallback
  try {
    const url = new URL(next, 'https://tenda.invalid')
    if (url.origin !== 'https://tenda.invalid') return fallback
    return url.pathname + url.search + url.hash
  } catch {
    return fallback
  }
}
