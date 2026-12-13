'use server'

import { db } from '@/lib/db'
import { accounts, users, venues } from '@/lib/db/schema'
import { seedDemoBusiness } from '@/lib/demo/seed'
import { eq } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'

const DEFAULT_THEME = 'tenda-light'

const createVenueSchema = z.object({
  venueName:     z.string().trim().min(1, 'Enter your business name').max(80, 'Keep the business name under 80 characters'),
  fullName:      z.string().trim().max(120, 'Keep your name under 120 characters'),
  contactNumber: z.string().trim().max(30, 'That contact number is too long').optional(),
  theme:         z.string().regex(/^[a-z][a-z0-9-]{0,30}$/).optional(),
  withDemo:      z.boolean().optional(),
})

type CreateVenueInput = z.input<typeof createVenueSchema>

export async function createVenue(input: CreateVenueInput) {
  // The user id and email always come from the signed-in session, never from
  // the browser, so nobody can create accounts or trials for someone else.
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const parsed = createVenueSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Please check the form and try again.' }
  }
  const { venueName, fullName, contactNumber, withDemo } = parsed.data
  const theme  = parsed.data.theme ?? DEFAULT_THEME
  const userId = user.id
  const email  = user.email ?? ''

  const existing = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (existing.length > 0) redirect('/dashboard')

  let venueId: string | undefined

  try {
    const trialStart  = new Date()
    const trialExpiry = new Date(trialStart.getTime() + 14 * 24 * 60 * 60 * 1000)
    // One transaction so a failure never leaves a half-made account behind.
    venueId = await db.transaction(async (tx) => {
      const [account] = await tx.insert(accounts).values({
        plan:           'pro',
        trialStartedAt: trialStart,
        planExpiresAt:  trialExpiry,
      }).returning()
      await tx.insert(users).values({
        id:            userId,
        accountId:     account.id,
        role:          'owner',
        fullName:      fullName || null,
        email:         email.trim() || null,
        contactNumber: contactNumber || null,
      })
      const [venue] = await tx.insert(venues).values({
        accountId: account.id,
        name:      venueName,
      }).returning()
      return venue.id
    })
  } catch (err) {
    console.error('createVenue error:', err)
    return { error: 'Something went wrong. Please try again.' }
  }

  if (withDemo && venueId) {
    try {
      // Starter sample: a Filipino carinderia menu with stock, suppliers and
      // a week of sales, so the dashboard and reports have something to show.
      const id = venueId
      await db.transaction(tx => seedDemoBusiness(tx, { venueId: id, userId, days: 7, starter: true }))
    } catch (err) {
      console.error('seedDemoBusiness error (non-fatal):', err)
    }
  }

  const cookieStore = await cookies()
  cookieStore.set('tenda-theme', theme, {
    path:     '/',
    maxAge:   31536000,
    sameSite: 'lax',
  })

  redirect('/dashboard')
}
