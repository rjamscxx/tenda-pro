import { redirect } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import TendaLogo from '@/components/ui/TendaLogo'
import Wordmark from '@/components/ui/Wordmark'
import SignupForm from './SignupForm'

export const metadata = { title: 'Create account — Tenda Pro' }

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string | string[]; invite?: string | string[] }>
}) {
  const params = await searchParams
  const rawEmail = typeof params.email === 'string' ? params.email.trim().slice(0, 254) : ''
  const defaultEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : ''
  const invited = params.invite === '1'

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (user) redirect('/dashboard')

  return (
    <div className="w-full max-w-sm space-y-4">
      {/* Back link */}
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-xs text-ink-4 hover:text-ink-2 transition-colors"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M8 2L4 6l4 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        Back to home
      </Link>

      <div className="glass glow rounded-2xl p-8 space-y-8">
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <TendaLogo size={26} variant="badge" />
            <Wordmark className="text-[17px]" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold text-ink">{invited ? 'Join your team' : 'Start for free'}</h1>
            <p className="text-sm text-ink-3">
              {invited
                ? 'Create your login with the email your manager invited. After you confirm it, you can join the business.'
                : 'Track sales, costs, and staff — all in one place.'}
            </p>
          </div>
        </div>
        <SignupForm defaultEmail={defaultEmail} />
      </div>
    </div>
  )
}
