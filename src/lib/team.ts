import { z } from 'zod'
import { SITE_URL } from '@/lib/site'

export const InviteSchema = z.object({
  email:    z.string().trim().toLowerCase().email('Enter a valid email address.').max(254),
  fullName: z.string().trim().max(80, 'Name is too long.').optional().default(''),
})

export type InviteInput = z.input<typeof InviteSchema>

/** Emails are compared lowercase everywhere invites are stored or matched. */
export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase()
}

/** Sign-up link an owner can send a teammate; the email field comes pre-filled. */
export function inviteSignupUrl(email: string, base: string = SITE_URL): string {
  const params = new URLSearchParams({ email: normalizeEmail(email), invite: '1' })
  return `${base.replace(/\/+$/, '')}/signup?${params.toString()}`
}

export type InviteState = 'open' | 'accepted' | 'revoked'

export function inviteState(row: { acceptedAt: Date | string | null; revokedAt: Date | string | null }): InviteState {
  if (row.revokedAt) return 'revoked'
  if (row.acceptedAt) return 'accepted'
  return 'open'
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Plain invite email: who invited them, to which business, and the sign-up link. */
export function inviteEmail(opts: { businessName: string; inviterName: string; inviteeName?: string; url: string }) {
  const business = opts.businessName.trim() || 'their business'
  const inviter = opts.inviterName.trim() || 'The owner'
  const hello = opts.inviteeName?.trim() ? `Hi ${opts.inviteeName.trim()},` : 'Hi,'
  const subject = `${inviter} invited you to ${business} on Tenda Pro`
  const text = [
    hello,
    '',
    `${inviter} added you as staff at ${business} on Tenda Pro, so you can ring up sales, update stock and run the daily checklists.`,
    '',
    `Create your login with this email address here: ${opts.url}`,
    '',
    'If you already signed up, just sign in and you will see the invite.',
  ].join('\n')
  const html = `<p>${escapeHtml(hello)}</p>
<p>${escapeHtml(inviter)} added you as staff at <strong>${escapeHtml(business)}</strong> on Tenda Pro, so you can ring up sales, update stock and run the daily checklists.</p>
<p><a href="${escapeHtml(opts.url)}">Create your login</a> with this email address.</p>
<p style="color:#6b7280;font-size:13px">If you already signed up, just sign in and you will see the invite.</p>`
  return { subject, text, html }
}
