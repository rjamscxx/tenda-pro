'use server'

import { db } from '@/lib/db'
import { accounts, venues, users, auditLogs } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireVenue } from '@/lib/queries/auth'
import { purgeVenue } from '@/lib/venue-purge'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdmin } from '@/lib/admin'
import { z } from 'zod'

const UpdateVenueSchema = z.object({
  name:                 z.string().min(1, 'Business name is required').max(120),
  timezone:             z.string().min(1).max(60),
  monthlyRevenueGoal:   z.number().int().min(0),
  monthlyExpenseBudget: z.number().int().min(0),
  dailyRevenueTarget:   z.number().int().min(0),
  foodCostTarget:       z.number().int().min(1).max(100),
  vatRegistered:        z.boolean(),
})

const UpdateProfileSchema = z.object({
  fullName: z.string().max(120),
})

const UpdateOnlineOrderingSchema = z.object({
  onlineOrderingEnabled: z.boolean(),
  gcashNumber: z.string().max(40),
  gcashName:   z.string().max(80),
})

export async function updateVenue(input: {
  name: string
  timezone: string
  monthlyRevenueGoal: number   // cents
  monthlyExpenseBudget: number // cents
  dailyRevenueTarget: number   // cents; 0 = auto-derive from monthly
  foodCostTarget: number       // percentage integer e.g. 35
  vatRegistered: boolean
}) {
  const parsed = UpdateVenueSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  const { venue } = await requireVenue()
  const name = parsed.data.name.trim()
  if (!name) return { error: 'Business name is required' }
  await db
    .update(venues)
    .set({
      name,
      timezone: input.timezone,
      monthlyRevenueGoal:   Math.max(0, Math.round(input.monthlyRevenueGoal)),
      monthlyExpenseBudget: Math.max(0, Math.round(input.monthlyExpenseBudget)),
      dailyRevenueTarget:   Math.max(0, Math.round(input.dailyRevenueTarget)),
      foodCostTarget:       Math.min(100, Math.max(1, Math.round(input.foodCostTarget || 35))),
      vatRegistered: input.vatRegistered,
      updatedAt: new Date(),
    })
    .where(eq(venues.id, venue.id))
  revalidatePath('/settings')
  revalidatePath('/(dashboard)', 'layout')
}

export async function updateOnlineOrdering(input: {
  onlineOrderingEnabled: boolean
  gcashNumber: string
  gcashName: string
}) {
  const parsed = UpdateOnlineOrderingSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  const { venue } = await requireVenue()
  await db
    .update(venues)
    .set({
      onlineOrderingEnabled: parsed.data.onlineOrderingEnabled,
      gcashNumber: parsed.data.gcashNumber.trim() || null,
      gcashName:   parsed.data.gcashName.trim() || null,
      updatedAt: new Date(),
    })
    .where(eq(venues.id, venue.id))
  revalidatePath('/settings')
}

export async function updateProfile(input: { fullName: string }) {
  const parsed = UpdateProfileSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  const { dbUser } = await requireVenue()
  const fullName = input.fullName.trim() || null
  await db.update(users).set({ fullName }).where(eq(users.id, dbUser.id))
  revalidatePath('/settings')
}

export async function startTrial() {
  const { account } = await requireVenue()
  if (account.trialStartedAt) return { error: 'Trial already used.' }
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
  await db.update(accounts).set({
    plan: 'pro',
    planExpiresAt: expiresAt,
    trialStartedAt: new Date(),
  }).where(eq(accounts.id, account.id))
  revalidatePath('/settings')
  revalidatePath('/(dashboard)', 'layout')
  revalidatePath('/employees')
  revalidatePath('/waste')
  revalidatePath('/payroll')
}

export async function activateSubscriptionRequest(requestId: string, userEmail: string) {
  const { authUser } = await requireVenue()
  if (!isAdmin(authUser)) throw new Error('Unauthorized')

  const normalizedEmail = userEmail.trim().toLowerCase()
  if (!normalizedEmail) throw new Error('Email is required')

  // Look up the account via users.email (indexed by 0012). Avoids paginating
  // supabase.auth.admin.listUsers(), which defaults to 50 rows per page.
  const dbUserRow = await db
    .select({ accountId: users.accountId })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1)
  if (!dbUserRow.length) throw new Error(`No account found for ${userEmail}`)

  const accountId = dbUserRow[0].accountId
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
  const supabase = createAdminClient()

  await db.update(accounts).set({ plan: 'pro', planExpiresAt: expiresAt, trialStartedAt: null }).where(eq(accounts.id, accountId))

  // Mark the request activated; surface mismatch so re-activation can't silently no-op.
  const { error: reqError, count } = await supabase
    .from('subscription_requests')
    .update({ status: 'activated' }, { count: 'exact' })
    .eq('id', requestId)
    .eq('status', 'pending')
  if (reqError) throw new Error(`Could not update request: ${reqError.message}`)
  if (count === 0) {
    // Account upgraded but request was already activated/rejected — log and continue.
    console.warn(`[activateSubscriptionRequest] request ${requestId} was not pending; account ${accountId} upgraded anyway`)
  }

  revalidatePath('/settings')
  revalidatePath('/(dashboard)', 'layout')
}

export async function adjustSubscriptionDays(accountId: string, daysRemaining: number) {
  const { authUser } = await requireVenue()
  if (!isAdmin(authUser)) throw new Error('Unauthorized')
  if (daysRemaining < 0 || daysRemaining > 3650) throw new Error('Invalid days')
  const newExpiry = new Date(Date.now() + Math.round(daysRemaining) * 24 * 60 * 60 * 1000)
  await db.update(accounts).set({ planExpiresAt: newExpiry }).where(eq(accounts.id, accountId))
  revalidatePath('/settings')
  revalidatePath('/(dashboard)', 'layout')
}

export async function rejectSubscriptionRequest(requestId: string) {
  const { authUser } = await requireVenue()
  if (!isAdmin(authUser)) throw new Error('Unauthorized')
  const supabase = createAdminClient()
  const { error } = await supabase.from('subscription_requests').update({ status: 'rejected' }).eq('id', requestId)
  if (error) throw new Error(`Could not reject request: ${error.message}`)
  revalidatePath('/settings')
  revalidatePath('/(dashboard)', 'layout')
}

export async function downgradeTofree() {
  const { account } = await requireVenue()
  await db.update(accounts).set({ plan: 'free', planExpiresAt: null }).where(eq(accounts.id, account.id))
  revalidatePath('/settings')
  revalidatePath('/(dashboard)', 'layout')
}

export async function deleteAccount() {
  const { authUser, venues: accountVenues, account } = await requireVenue()

  // Every venue on the account goes, not only the one that is open, and all
  // of it happens in one transaction so a failure leaves nothing half-deleted.
  await db.transaction(async (tx) => {
    for (const v of accountVenues) {
      await purgeVenue(tx, v.id)
    }
    // Payment history is logged against the account rather than a venue.
    await tx.delete(auditLogs).where(eq(auditLogs.recordId, account.id))
    await tx.delete(users).where(eq(users.accountId, account.id))
    await tx.delete(accounts).where(eq(accounts.id, account.id))
  })

  // Remove the Supabase sign-in last, once the data is gone.
  const adminClient = createAdminClient()
  const { error } = await adminClient.auth.admin.deleteUser(authUser.id)
  if (error) console.error('[deleteAccount] auth user delete failed:', error.message)

  redirect('/')
}
