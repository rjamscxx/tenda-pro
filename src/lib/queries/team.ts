import { and, asc, eq, isNull } from 'drizzle-orm'
import { db } from '@/lib/db'
import { staffInvites, users, venues } from '@/lib/db/schema'
import { firstName } from '@/lib/people'

// Read helpers for staff logins. Kept out of the 'use server' actions file so
// they can't be called from the browser with someone else's account or email.

/** Team list for the page: everyone with a login on the account, plus open invites. */
export async function getTeam(accountId: string) {
  const account = { id: accountId }
  const members = await db.select({
    id: users.id, fullName: users.fullName, email: users.email, role: users.role, createdAt: users.createdAt,
  }).from(users).where(eq(users.accountId, account.id)).orderBy(asc(users.createdAt))

  let invites: { id: string; email: string; fullName: string | null; createdAt: Date }[] = []
  let invitesReady = true
  try {
    invites = await db.select({
      id: staffInvites.id, email: staffInvites.email, fullName: staffInvites.fullName, createdAt: staffInvites.createdAt,
    }).from(staffInvites)
      .where(and(eq(staffInvites.accountId, account.id), isNull(staffInvites.acceptedAt), isNull(staffInvites.revokedAt)))
      .orderBy(asc(staffInvites.createdAt))
  } catch (e) {
    // The staff_invites table comes from a manual migration; until it is
    // applied, show the page with a note instead of an error.
    console.error('[getTeam] staff_invites unavailable', e instanceof Error ? e.message : e)
    invitesReady = false
  }
  return { members, invites, invitesReady }
}

/** Open invites for a signed-in person who has no business yet (onboarding). */
export async function findInvitesForEmail(email: string) {
  try {
    return await db.select({
      id:          staffInvites.id,
      accountId:   staffInvites.accountId,
      fullName:    staffInvites.fullName,
      businessName: venues.name,
      venueCreatedAt: venues.createdAt,
    })
      .from(staffInvites)
      .innerJoin(venues, eq(venues.accountId, staffInvites.accountId))
      .where(and(eq(staffInvites.email, email), isNull(staffInvites.acceptedAt), isNull(staffInvites.revokedAt)))
      .orderBy(asc(staffInvites.createdAt), asc(venues.createdAt))
  } catch (e) {
    console.error('[findInvitesForEmail] staff_invites unavailable', e instanceof Error ? e.message : e)
    return []
  }
}

/**
 * Short display names for everyone on the account, keyed by user id. Lists
 * use it to show who rang up a sale or logged an expense. It returns an empty
 * map for a one-person account, where a name on every row would be noise.
 */
export async function teamNames(accountId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ id: users.id, fullName: users.fullName, email: users.email })
    .from(users)
    .where(eq(users.accountId, accountId))
  if (rows.length < 2) return new Map()
  return new Map(rows.map(r => [r.id, firstName(r.fullName, r.email)]))
}
