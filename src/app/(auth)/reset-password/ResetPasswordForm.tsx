'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { authErrorMessage, isNetworkError, linkErrorFromUrl, NETWORK_MESSAGE } from '@/lib/auth-errors'

export default function ResetPasswordForm() {
  const router = useRouter()
  const [password, setPassword]     = useState('')
  const [showPass, setShowPass]     = useState(false)
  const [ready, setReady]           = useState(false)
  // Set when the link can't be used (expired, already used, opened in another
  // browser, or the sign-in service couldn't be reached).
  const [linkProblem, setLinkProblem] = useState('')
  const [error, setError]           = useState('')
  const [loading, setLoading]       = useState(false)

  // The reset email brings the person here with a one-time code. The browser
  // client swaps it for a recovery session on load (PKCE), then fires
  // PASSWORD_RECOVERY. We also accept a session that is already there, and we
  // stop waiting after a while instead of spinning forever.
  useEffect(() => {
    const fromUrl = linkErrorFromUrl(window.location.search, window.location.hash)
    if (fromUrl) {
      const t = window.setTimeout(() => setLinkProblem(fromUrl), 0)
      return () => window.clearTimeout(t)
    }

    let done = false
    const finish = (ok: boolean, problem = '') => {
      if (done) return
      done = true
      if (ok) setReady(true)
      else setLinkProblem(problem)
    }

    let unsubscribe = () => {}
    try {
      const supabase = createClient()
      const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY' || (session && event === 'SIGNED_IN')) finish(true)
      })
      unsubscribe = () => subscription.unsubscribe()
      supabase.auth
        .getSession()
        .then(({ data, error: sessionError }) => {
          if (data.session) finish(true)
          else if (sessionError && isNetworkError(sessionError)) finish(false, NETWORK_MESSAGE)
        })
        .catch((err) => {
          if (isNetworkError(err)) finish(false, NETWORK_MESSAGE)
        })
    } catch (err) {
      finish(false, authErrorMessage(err))
    }

    const timer = window.setTimeout(
      () =>
        finish(
          false,
          'This reset link has expired, was already used, or was opened in a different browser. Request a new one and open it on this device.',
        ),
      10_000,
    )
    return () => {
      window.clearTimeout(timer)
      unsubscribe()
    }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    setLoading(true)
    setError('')

    let updateError: unknown = null
    try {
      const supabase = createClient()
      ;({ error: updateError } = await supabase.auth.updateUser({ password }))
    } catch (err) {
      updateError = err
    }

    if (updateError) {
      setError(authErrorMessage(updateError))
      setLoading(false)
      return
    }

    router.refresh()
    router.push('/dashboard')
  }

  if (linkProblem) {
    return (
      <div className="space-y-4 text-center py-2">
        <p className="text-sm text-ink">{linkProblem}</p>
        <a href="/forgot-password" className="inline-block w-full py-2.5 btn-primary rounded-lg text-sm font-semibold">
          Request a new link
        </a>
        <a href="/login" className="block text-sm text-ink-3 hover:text-ink">
          Back to sign in
        </a>
      </div>
    )
  }

  if (!ready) {
    return (
      <div className="space-y-4 text-center py-4">
        <div className="w-8 h-8 rounded-full border-2 border-accent border-t-transparent animate-spin mx-auto" />
        <p className="text-sm text-ink-3">Verifying reset link…</p>
        <p className="text-xs text-ink-4">
          If nothing happens,{' '}
          <a href="/forgot-password" className="text-accent hover:underline">request a new link</a>.
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <label className="text-xs font-medium text-ink-3 uppercase tracking-wider">New password</label>
        <div className="relative">
          <input
            type={showPass ? 'text' : 'password'}
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            className="w-full px-3 py-2.5 pr-10 rounded-lg bg-surface border border-hair text-ink text-sm placeholder:text-ink-4 focus:outline-none focus:border-accent transition-colors"
            placeholder="8+ characters"
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPass(p => !p)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-4 hover:text-ink-2 transition-colors"
            aria-label={showPass ? 'Hide password' : 'Show password'}
          >
            {showPass ? (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M2 8s2.5-4 6-4 6 4 6 4-2.5 4-6 4-6-4-6-4z" stroke="currentColor" strokeWidth="1.4"/>
                <circle cx="8" cy="8" r="1.5" stroke="currentColor" strokeWidth="1.4"/>
                <path d="M2 2l12 12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M2 8s2.5-4 6-4 6 4 6 4-2.5 4-6 4-6-4-6-4z" stroke="currentColor" strokeWidth="1.4"/>
                <circle cx="8" cy="8" r="1.5" stroke="currentColor" strokeWidth="1.4"/>
              </svg>
            )}
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      <button
        type="submit"
        disabled={loading}
        className="w-full py-2.5 btn-primary rounded-lg text-sm font-semibold disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {loading ? 'Updating…' : 'Set new password'}
      </button>
    </form>
  )
}
