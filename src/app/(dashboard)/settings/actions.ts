'use server'

import { db } from '@/lib/db'
import { accounts, venues, users, auditLogs, businessProfiles } from '@/lib/db/schema'
import { isMissingTable } from '@/lib/queries/payments'
import { cleanTin } from '@/lib/receipts'
import { and, eq, inArray } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireVenue } from '@/lib/queries/auth'
import { ownerOnlyError } from '@/lib/permissions'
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

const BusinessProfileSchema = z.object({
  registeredName: z.string().max(120, 'Keep the registered name under 120 characters.'),
  tin:            z.string().max(30),
  address:        z.string().max(200, 'Keep the address under 200 characters.'),
  ptuNumber:      z.string().max(40, 'That PTU number looks too long.'),
  receiptFooter:  z.string().max(200, 'Keep the footer under 200 characters.'),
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
  const { venue, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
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
  const { venue, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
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

/** The registered name, TIN, address and PTU printed on receipts and the Z-reading. Owner only. */
export async function saveBusinessProfile(input: z.infer<typeof BusinessProfileSchema>): Promise<{ error?: string }> {
  const parsed = BusinessProfileSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the details and try again.' }
  const { venue, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
  const d = parsed.data
  const tin = cleanTin(d.tin)
  if (tin && tin.replace(/-/g, '').length < 9) return { error: 'A TIN has at least 9 digits.' }
  const values = {
    registeredName: d.registeredName.trim() || null,
    tin:            tin || null,
    address:        d.address.trim() || null,
    ptuNumber:      d.ptuNumber.trim() || null,
    receiptFooter:  d.receiptFooter.trim() || null,
    updatedAt:      new Date(),
  }
  try {
    await db.insert(businessProfiles).values({ venueId: venue.id, ...values })
      .onConflictDoUpdate({ target: businessProfiles.venueId, set: values })
  } catch (e) {
    if (isMissingTable(e)) return { error: 'Receipt details need a quick database update first. Run npm run db:apply-manual once.' }
    throw e
  }
  revalidatePath('/settings')
  revalidatePath('/pos')
  revalidatePath('/close-day')
  return {}
}

export async function updateProfile(input: { fullName: string }) {
  const parsed = UpdateProfileSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  const { dbUser } = await requireVenue()
  const fullName = input.fullName.trim() || null
  await db.update(users).set({ fullName }).where(eq(users.id, dbUser.id))
  revalidatePath('/settings')
}

const TRIAL_USED = 'Your free trial has already been used. Subscribe to keep Pro.'

export async function startTrial(): Promise<{ error?: string }> {
  const { account, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
  if (account.trialStartedAt) return { error: TRIAL_USED }

  // A paid activation clears trialStartedAt (that is how the app tells a paid
  // plan from a trial), so an account that has ever paid must be checked
  // separately, or it could take a second free trial after its plan ends.
  const email = dbUser.email?.trim().toLowerCase()
  if (email) {
    const { data: activated, error: reqError } = await createAdminClient()
      .from('subscription_requests')
      .select('id')
      .eq('email', email)
      .eq('status', 'activated')
      .limit(1)
    if (reqError) {
      console.error('[startTrial] subscription lookup failed', reqError.message)
      return { error: 'Could not start the trial right now. Try again in a moment.' }
    }
    if (activated && activated.length > 0) return { error: TRIAL_USED }
  }

  const result = await db.transaction(async (tx) => {
    // Lock the row so two quick clicks cannot both start a trial.
    const [row] = await tx.select().from(accounts).where(eq(accounts.id, account.id)).for('update')
    if (!row || row.trialStartedAt) return 'used' as const
    const [paid] = await tx.select({ id: auditLogs.id }).from(auditLogs)
      .where(and(
        eq(auditLogs.recordId, account.id),
        inArray(auditLogs.action, ['payment.paid', 'plan.activated']),
      ))
      .limit(1)
    if (paid) return 'used' as const

    const now = new Date()
    await tx.update(accounts).set({
      plan: 'pro',
      planExpiresAt: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
      trialStartedAt: now,
    }).where(eq(accounts.id, account.id))
    return 'started' as const
  })
  if (result === 'used') return { error: TRIAL_USED }

  revalidatePath('/settings')
  revalidatePath('/(dashboard)', 'layout')
  revalidatePath('/employees')
  revalidatePath('/waste')
  revalidatePath('/payroll')
  return {}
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

  await db.transaction(async (tx) => {
    await tx.update(accounts).set({ plan: 'pro', planExpiresAt: expiresAt, trialStartedAt: null }).where(eq(accounts.id, accountId))
    // Keeps a record that this account has paid, which startTrial checks.
    await tx.insert(auditLogs).values({
      action:    'plan.activated',
      tableName: 'accounts',
      recordId:  accountId,
      newData:   { plan: 'pro', planExpiresAt: expiresAt, requestId },
    })
  })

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
  const { account, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
  await db.update(accounts).set({ plan: 'free', planExpiresAt: null }).where(eq(accounts.id, account.id))
  revalidatePath('/settings')
  revalidatePath('/(dashboard)', 'layout')
}

export async function deleteAccount() {
  const { authUser, venues: accountVenues, account, dbUser } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }

  // Staff logins on this account are removed too, so a former cashier can't
  // sign in to an empty account or reuse the email on another one.
  const memberIds = (await db.select({ id: users.id }).from(users).where(eq(users.accountId, account.id)))
    .map(u => u.id)
    .filter(id => id !== authUser.id)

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
  for (const id of memberIds) {
    const { error: memberErr } = await adminClient.auth.admin.deleteUser(id)
    if (memberErr) console.error('[deleteAccount] staff sign-in delete failed:', memberErr.message)
  }
  const { error } = await adminClient.auth.admin.deleteUser(authUser.id)
  if (error) console.error('[deleteAccount] auth user delete failed:', error.message)

  redirect('/')
}
