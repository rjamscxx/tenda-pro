'use server'

import { revalidatePath } from 'next/cache'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db'
import { staffInvites, users } from '@/lib/db/schema'
import { requireVenue } from '@/lib/queries/auth'
import { ownerOnlyError } from '@/lib/permissions'
import { isPro } from '@/lib/plan'
import { InviteSchema, type InviteInput, inviteEmail, inviteSignupUrl } from '@/lib/team'
import { resend, isEmailConfigured } from '@/lib/resend'

const isId = (v: string) => z.string().uuid().safeParse(v).success

const PRO_ONLY = 'Staff logins are a Pro feature. Upgrade in Settings to invite your team.'

export async function inviteStaff(input: InviteInput): Promise<{ error?: string; emailed?: boolean; link?: string }> {
  const parsed = InviteSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the details and try again.' }
  const { email, fullName } = parsed.data

  const { account, dbUser, venue } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
  if (!isPro(account)) return { error: PRO_ONLY }

  // A login belongs to exactly one business, so an email that already has a
  // Tenda Pro login can't be added to another one.
  const [existing] = await db.select({ accountId: users.accountId }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1)
  if (existing) {
    return {
      error: existing.accountId === account.id
        ? 'This person is already on your team.'
        : 'This email already has its own Tenda Pro business. Ask them for a different email to use with yours.',
    }
  }

  let created: { id: string } | undefined
  try {
    ;[created] = await db.insert(staffInvites).values({
      accountId: account.id,
      email,
      fullName:  fullName || null,
      invitedBy: dbUser.id,
    }).onConflictDoNothing().returning({ id: staffInvites.id })
  } catch (err) {
    console.error('[inviteStaff] insert failed', err instanceof Error ? err.message : err)
    return { error: 'Invites are not set up yet. Run the database update, then try again.' }
  }
  if (!created) return { error: 'This email already has an open invite. Copy its link from the list below.' }

  const link = inviteSignupUrl(email)
  let emailed = false
  if (isEmailConfigured()) {
    const msg = inviteEmail({
      businessName: venue.name,
      inviterName:  dbUser.fullName ?? '',
      inviteeName:  fullName,
      url:          link,
    })
    const { error } = await resend.emails.send({
      to: email, subject: msg.subject, html: msg.html, text: msg.text,
      replyTo: dbUser.email ?? undefined,
    })
    if (error) console.error('[inviteStaff] invite email failed', error.message)
    emailed = !error
  }

  revalidatePath('/team')
  return { emailed, link }
}

export async function revokeInvite(inviteId: string): Promise<{ error?: string }> {
  const { account, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
  if (!isId(inviteId)) return { error: 'That invite was not found.' }

  const res = await db.update(staffInvites)
    .set({ revokedAt: new Date() })
    .where(and(
      eq(staffInvites.id, inviteId),
      eq(staffInvites.accountId, account.id),
      isNull(staffInvites.acceptedAt),
      isNull(staffInvites.revokedAt),
    ))
    .returning({ id: staffInvites.id })
  if (res.length === 0) return { error: 'That invite was already used or cancelled.' }
  revalidatePath('/team')
  return {}
}

/**
 * Takes a staff member off the account. Their past sales, checklists and
 * other records stay; the login itself is left in Supabase, and next time
 * they sign in they land on the set-up page with no access to this business.
 */
export async function removeStaff(userId: string): Promise<{ error?: string }> {
  const { account, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
  if (userId === dbUser.id) return { error: "You can't remove yourself." }
  if (!isId(userId)) return { error: 'That staff member was not found.' }

  const res = await db.delete(users)
    .where(and(eq(users.id, userId), eq(users.accountId, account.id), eq(users.role, 'staff')))
    .returning({ id: users.id })
  if (res.length === 0) return { error: 'That staff member was not found.' }
  revalidatePath('/team')
  return {}
}
