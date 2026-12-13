import { describe, it, expect, beforeEach } from 'vitest'
import { createHmac } from 'crypto'
import { verifyWebhookSignature, planForAmount, PLAN_AMOUNTS } from './paymongo'

const SECRET = 'whsec_test_secret'

function makeSignature(body: string, timestamp: string, secret = SECRET): string {
  const hash = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')
  return `t=${timestamp},te=${hash},li=${hash}`
}

beforeEach(() => {
  process.env.PAYMONGO_WEBHOOK_SECRET = SECRET
})

// Helper — returns a Unix-seconds timestamp string that's inside the 5-minute
// replay window (so verifyWebhookSignature doesn't reject it as stale).
function freshTimestamp(): string {
  return Math.floor(Date.now() / 1000).toString()
}

describe('verifyWebhookSignature', () => {
  it('returns true for a valid signature', () => {
    const body = JSON.stringify({ data: { attributes: { type: 'checkout_session.payment.paid' } } })
    const ts = freshTimestamp()
    const sig = makeSignature(body, ts)
    expect(verifyWebhookSignature(body, sig)).toBe(true)
  })

  it('accepts a live-mode event, signed in li with te left empty', () => {
    const body = JSON.stringify({ data: { attributes: { type: 'checkout_session.payment.paid', livemode: true } } })
    const ts = freshTimestamp()
    const hash = createHmac('sha256', SECRET).update(`${ts}.${body}`).digest('hex')
    expect(verifyWebhookSignature(body, `t=${ts},te=,li=${hash}`)).toBe(true)
  })

  it('accepts a test-mode event, signed in te with li left empty', () => {
    const body = JSON.stringify({ data: { attributes: { type: 'checkout_session.payment.paid', livemode: false } } })
    const ts = freshTimestamp()
    const hash = createHmac('sha256', SECRET).update(`${ts}.${body}`).digest('hex')
    expect(verifyWebhookSignature(body, `t=${ts},te=${hash},li=`)).toBe(true)
  })

  it('rejects a live-mode header whose li does not match', () => {
    const body = '{}'
    const ts = freshTimestamp()
    const good = createHmac('sha256', SECRET).update(`${ts}.${body}`).digest('hex')
    expect(verifyWebhookSignature(body, `t=${ts},te=${good},li=${'0'.repeat(64)}`)).toBe(false)
  })

  it('returns false when signature is tampered', () => {
    const body = JSON.stringify({ data: {} })
    const sig = makeSignature(body, freshTimestamp())
    expect(verifyWebhookSignature(body + 'x', sig)).toBe(false)
  })

  it('returns false when timestamp is missing', () => {
    const body = '{}'
    expect(verifyWebhookSignature(body, 'te=abc123')).toBe(false)
  })

  it('returns false when both te and li are missing', () => {
    const body = '{}'
    expect(verifyWebhookSignature(body, `t=${freshTimestamp()}`)).toBe(false)
  })

  it('returns false with wrong secret', () => {
    const body = '{}'
    const sig = makeSignature(body, freshTimestamp(), 'wrong_secret')
    expect(verifyWebhookSignature(body, sig)).toBe(false)
  })

  it('returns false for a stale timestamp (replay-attack window)', () => {
    const body = '{}'
    const staleTs = (Math.floor(Date.now() / 1000) - 600).toString() // 10 min old
    const sig = makeSignature(body, staleTs)
    expect(verifyWebhookSignature(body, sig)).toBe(false)
  })

  it('throws when PAYMONGO_WEBHOOK_SECRET is not set', () => {
    delete process.env.PAYMONGO_WEBHOOK_SECRET
    expect(() => verifyWebhookSignature('{}', 't=123,te=abc')).toThrow('PAYMONGO_WEBHOOK_SECRET is not set')
  })
})

describe('planForAmount', () => {
  it('charges the advertised prices in centavos (₱399/mo, ₱4,000/yr)', () => {
    expect(PLAN_AMOUNTS.pro_monthly).toBe(39900)
    expect(PLAN_AMOUNTS.pro_annual).toBe(400000)
  })

  it('maps the monthly price to 30 days of Pro', () => {
    expect(planForAmount(39900)).toEqual({ plan: 'pro', days: 30 })
  })

  it('maps the annual price to 365 days of Pro', () => {
    expect(planForAmount(400000)).toEqual({ plan: 'pro', days: 365 })
  })

  it('rejects the old test amounts and anything else', () => {
    expect(planForAmount(1000)).toBeNull()
    expect(planForAmount(30000)).toBeNull()
    expect(planForAmount(0)).toBeNull()
  })
})
