// Turns Supabase Auth errors into words an owner can act on.
//
// The one that matters most: when the browser can't reach the sign-in service
// at all (the service is paused or down, the network dropped, an ad blocker
// ate the request), supabase-js reports a bare "Failed to fetch" with status 0
// (AuthRetryableFetchError). That reads like a bug, so say what happened.

export const NETWORK_MESSAGE =
  "We couldn't reach the sign-in service. Check your connection and try again in a minute."

const KNOWN: Record<string, string> = {
  'Invalid login credentials': 'Incorrect email or password.',
  'Email not confirmed': 'Please confirm your email before signing in.',
  'User already registered': 'An account with this email already exists. Try signing in.',
  'Password should be at least 6 characters': 'Password must be at least 8 characters.',
  'Unable to validate email address: invalid format': "That doesn't look like a valid email address.",
  'New password should be different from the old password.':
    'Pick a password you haven\'t used on this account before.',
  'Auth session missing!': 'This reset link has expired or was already used. Request a new one.',
}

type AuthLikeError = { message?: unknown; status?: unknown; name?: unknown }

export function isNetworkError(err: unknown): boolean {
  if (!err) return false
  if (err instanceof TypeError) return true // fetch() itself threw
  const e = err as AuthLikeError
  const msg = typeof e.message === 'string' ? e.message : ''
  return (
    e.name === 'AuthRetryableFetchError' ||
    e.status === 0 ||
    /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(msg)
  )
}

export function authErrorMessage(err: unknown): string {
  if (isNetworkError(err)) return NETWORK_MESSAGE
  const e = (err ?? {}) as AuthLikeError
  const msg = typeof e.message === 'string' ? e.message.trim() : ''
  if (!msg) return 'Something went wrong. Please try again.'
  if (KNOWN[msg]) return KNOWN[msg]
  if (/for security purposes, you can only request this after/i.test(msg)) {
    return 'A link was just sent. Wait a minute before asking for another.'
  }
  if (/rate limit|too many requests/i.test(msg) || e.status === 429) {
    return 'Too many tries in a short time. Wait a minute, then try again.'
  }
  return msg
}

/**
 * Reads an error Supabase put on a redirect URL (query or #hash), e.g.
 * #error=access_denied&error_code=otp_expired&error_description=...
 */
export function linkErrorFromUrl(search: string, hash: string): string | null {
  const params = new URLSearchParams(search)
  const h = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
  const code = params.get('error_code') ?? h.get('error_code')
  const error = params.get('error') ?? h.get('error')
  if (!code && !error) return null
  if (code === 'otp_expired') {
    return 'This reset link has expired or was already used. Request a new one.'
  }
  return 'This reset link is no longer valid. Request a new one.'
}
