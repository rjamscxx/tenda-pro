import { describe, it, expect } from 'vitest'
import { InviteSchema, normalizeEmail, inviteSignupUrl, inviteState, inviteEmail } from './team'

describe('team helpers', () => {
  it('normalizes invite emails to lowercase', () => {
    const r = InviteSchema.safeParse({ email: '  Maria@Example.COM ', fullName: ' Maria ' })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.email).toBe('maria@example.com')
      expect(r.data.fullName).toBe('Maria')
    }
    expect(normalizeEmail(' A@B.co ')).toBe('a@b.co')
    expect(normalizeEmail(null)).toBe('')
  })

  it('rejects a bad email', () => {
    expect(InviteSchema.safeParse({ email: 'not-an-email' }).success).toBe(false)
  })

  it('builds a sign-up link with the email filled in', () => {
    expect(inviteSignupUrl('Maria@Example.com', 'https://tenda-pro.vercel.app/'))
      .toBe('https://tenda-pro.vercel.app/signup?email=maria%40example.com&invite=1')
  })

  it('reads invite state', () => {
    expect(inviteState({ acceptedAt: null, revokedAt: null })).toBe('open')
    expect(inviteState({ acceptedAt: new Date(), revokedAt: null })).toBe('accepted')
    expect(inviteState({ acceptedAt: null, revokedAt: new Date() })).toBe('revoked')
  })

  it('escapes names in the invite email', () => {
    const m = inviteEmail({ businessName: '<b>Kusina</b>', inviterName: 'Nena', url: 'https://x.test/signup' })
    expect(m.subject).toBe('Nena invited you to <b>Kusina</b> on Tenda Pro')
    expect(m.html).toContain('&lt;b&gt;Kusina&lt;/b&gt;')
    expect(m.html).not.toContain('<b>Kusina</b>')
  })
})
