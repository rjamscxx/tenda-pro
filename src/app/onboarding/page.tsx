import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import TendaLogo from '@/components/ui/TendaLogo'
import Wordmark from '@/components/ui/Wordmark'
import OnboardingForm from './OnboardingForm'
import JoinInvite from './JoinInvite'
import { findInvitesForEmail } from '@/lib/queries/team'
import { normalizeEmail } from '@/lib/team'

export const metadata = { title: 'Set up your business — Tenda Pro' }

export default async function OnboardingPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const existing = await db.select({ id: users.id }).from(users).where(eq(users.id, user.id)).limit(1)
  if (existing.length > 0) redirect('/dashboard')

  // Open staff invites for this email. Only shown once the email is confirmed,
  // so nobody can claim an invite by signing up with someone else's address.
  const rows = user.email_confirmed_at ? await findInvitesForEmail(normalizeEmail(user.email)) : []
  const seen = new Set<string>()
  const invites = rows.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))

  return (
    <div
      className="min-h-full flex items-center justify-center px-4 relative overflow-hidden"
      style={{ background: 'var(--gradient-hero)' }}
    >
      <div
        className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[480px] h-[480px] rounded-full pointer-events-none"
        style={{
          background: 'radial-gradient(circle, var(--accent-glow) 0%, transparent 70%)',
          filter: 'blur(40px)',
        }}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md glass glow rounded-2xl p-8 space-y-8">
        <div className="space-y-1">
          <div className="flex items-center gap-2 mb-4">
            <TendaLogo size={26} variant="badge" />
            <Wordmark className="text-[17px]" />
          </div>
          <h1 className="text-2xl font-semibold text-ink">
            {invites.length > 0 ? 'Join your team' : 'Set up your business'}
          </h1>
          <p className="text-sm text-ink-3">
            {invites.length > 0
              ? 'Accept an invite below, or set up a business of your own.'
              : 'You can change this later in Settings.'}
          </p>
        </div>
        {invites.length > 0 && (
          <div className="space-y-3">
            {invites.map((inv) => (
              <JoinInvite key={inv.id} inviteId={inv.id} businessName={inv.businessName} />
            ))}
            <div className="flex items-center gap-3 pt-2" aria-hidden="true">
              <span className="h-px flex-1 bg-[var(--hair)]" />
              <span className="text-[11px] text-ink-4 uppercase tracking-wider">or start your own</span>
              <span className="h-px flex-1 bg-[var(--hair)]" />
            </div>
          </div>
        )}
        <OnboardingForm
          contactNumber={
            // Captured from the signup form into auth user_metadata so the
            // owner doesn't have to re-type it during onboarding.
            typeof user.user_metadata?.contact_number === 'string'
              ? user.user_metadata.contact_number
              : ''
          }
        />
      </div>
    </div>
  )
}
