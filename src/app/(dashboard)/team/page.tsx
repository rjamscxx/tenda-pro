import { redirect } from 'next/navigation'
import { requireVenue } from '@/lib/queries/auth'
import { isPro } from '@/lib/plan'
import { isOwner } from '@/lib/permissions'
import { canStartTrial } from '@/lib/queries/trial'
import { getTeam } from '@/lib/queries/team'
import { inviteSignupUrl } from '@/lib/team'
import { isEmailConfigured } from '@/lib/resend'
import ProLockPage from '@/components/ui/ProLockPage'
import TeamClient from './TeamClient'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Team — Tenda Pro' }

export default async function TeamPage() {
  const { account, dbUser } = await requireVenue()
  if (!isOwner(dbUser)) redirect('/dashboard')

  if (!isPro(account)) {
    return <ProLockPage feature="Staff Logins" hasUsedTrial={!(await canStartTrial(account))} />
  }

  const { members, invites, invitesReady } = await getTeam(account.id)

  return (
    <div className="flex flex-col h-full">
      <TeamClient
        meId={dbUser.id}
        members={members.map((m) => ({
          id: m.id, fullName: m.fullName, email: m.email, role: m.role, since: m.createdAt.toISOString(),
        }))}
        invites={invites.map((i) => ({
          id: i.id, email: i.email, fullName: i.fullName, sentAt: i.createdAt.toISOString(), link: inviteSignupUrl(i.email),
        }))}
        invitesReady={invitesReady}
        emailReady={isEmailConfigured()}
      />
    </div>
  )
}
