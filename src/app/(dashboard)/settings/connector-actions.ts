'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireVenue } from '@/lib/queries/auth'
import { ownerOnlyError } from '@/lib/permissions'
import { isPro } from '@/lib/plan'
import { writeAudit } from '@/lib/audit'
import { isMissingTable } from '@/lib/queries/payments'
import { createPersonalToken, revokeConnection } from '@/lib/mcp/store'

const NOT_READY = 'The Claude connector needs a quick database update. Run npm run db:apply-manual once, then try again.'
const NameSchema = z.string().trim().min(1, 'Give the token a name, like "Claude Code on my laptop".').max(60, 'Keep the name under 60 characters.')

/** Makes a personal access token. The token itself is returned once and never stored. */
export async function createClaudeToken(input: { name: string }): Promise<{ token?: string; error?: string }> {
  const { venue, dbUser, account } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
  if (!isPro(account)) return { error: 'Connecting Claude is part of Tenda Pro.' }
  const parsed = NameSchema.safeParse(input?.name)
  if (!parsed.success) return { error: parsed.error.issues[0].message }

  try {
    const res = await createPersonalToken({ accountId: account.id, userId: dbUser.id, name: parsed.data })
    if ('error' in res) return { error: res.error }
    await writeAudit({
      venueId: venue.id, userId: dbUser.id, action: 'claude.token_created',
      tableName: 'mcp_tokens', recordId: account.id, newData: { name: parsed.data },
    })
    revalidatePath('/settings')
    return { token: res.token }
  } catch (e) {
    if (isMissingTable(e)) return { error: NOT_READY }
    throw e
  }
}

export async function revokeClaudeConnection(input: { id: string }): Promise<{ error?: string }> {
  const { venue, dbUser, account } = await requireVenue()
  const ownerErr = ownerOnlyError(dbUser)
  if (ownerErr) return { error: ownerErr }
  const id = z.string().uuid().safeParse(input?.id)
  if (!id.success) return { error: 'That connection could not be found.' }

  try {
    const name = await revokeConnection(account.id, id.data)
    if (name === null) return { error: 'That connection was already removed.' }
    await writeAudit({
      venueId: venue.id, userId: dbUser.id, action: 'claude.revoked',
      tableName: 'mcp_tokens', recordId: id.data, newData: { name },
    })
    revalidatePath('/settings')
    return {}
  } catch (e) {
    if (isMissingTable(e)) return { error: NOT_READY }
    throw e
  }
}
