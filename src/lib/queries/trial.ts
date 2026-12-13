import { cache } from 'react'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { auditLogs } from '@/lib/db/schema'

/**
 * Whether the account can still start its one free trial, for deciding if a
 * "Start free trial" button should show. startTrial() on the server stays the
 * final check (it also looks at subscription requests); this only keeps the
 * button off screens where it would be refused.
 */
export const canStartTrial = cache(async (account: { id: string; trialStartedAt: Date | null }) => {
  if (account.trialStartedAt) return false
  const [paid] = await db
    .select({ id: auditLogs.id })
    .from(auditLogs)
    .where(and(
      eq(auditLogs.recordId, account.id),
      inArray(auditLogs.action, ['payment.paid', 'plan.activated']),
    ))
    .limit(1)
  return !paid
})
