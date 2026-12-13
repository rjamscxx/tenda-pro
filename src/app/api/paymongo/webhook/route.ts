import { NextRequest, NextResponse } from 'next/server'
import { verifyWebhookSignature, planForAmount } from '@/lib/paymongo'
import { db } from '@/lib/db'
import { accounts, auditLogs } from '@/lib/db/schema'
import { and, eq, sql } from 'drizzle-orm'

export const runtime = 'nodejs'

interface PayMongoEvent {
  data: {
    id?: string
    attributes: {
      type: string
      data: {
        id?: string
        attributes: {
          status: string
          line_items?: { amount: number; quantity: number }[]
          metadata?: { account_id?: string }
        }
      }
    }
  }
}

export async function POST(req: NextRequest) {
  const body = await req.text()
  const sig = req.headers.get('paymongo-signature') ?? ''

  try {
    if (!verifyWebhookSignature(body, sig)) {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
    }
  } catch (err) {
    console.error('[paymongo/webhook] sig error', err)
    return NextResponse.json({ error: 'Webhook misconfigured' }, { status: 500 })
  }

  let event: PayMongoEvent
  try {
    event = JSON.parse(body) as PayMongoEvent
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const type = event.data.attributes.type
  const session = event.data.attributes.data.attributes
  const accountId = session.metadata?.account_id

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (type === 'checkout_session.payment.paid' && accountId && UUID_RE.test(accountId)) {
    // Derive plan from the amount actually paid (don't trust client metadata)
    const paidAmount = (session.line_items ?? []).reduce(
      (sum, li) => sum + li.amount * li.quantity,
      0,
    )
    const billing = planForAmount(paidAmount)
    if (!billing) {
      console.error('[paymongo/webhook] unknown amount', { paidAmount, accountId })
      return NextResponse.json({ error: 'Unknown plan amount' }, { status: 400 })
    }

    // PayMongo retries a webhook until it gets a 2xx, so the same payment can
    // arrive more than once. Each checkout session is applied only once.
    const paymentRef = event.data.attributes.data.id ?? event.data.id ?? null

    const result = await db.transaction(async (tx) => {
      const [account] = await tx.select().from(accounts)
        .where(eq(accounts.id, accountId)).limit(1).for('update')
      if (!account) return 'no-account' as const

      if (paymentRef) {
        const [seen] = await tx.select({ id: auditLogs.id }).from(auditLogs)
          .where(and(
            eq(auditLogs.action, 'payment.paid'),
            eq(auditLogs.recordId, accountId),
            sql`${auditLogs.newData}->>'paymentRef' = ${paymentRef}`,
          ))
          .limit(1)
        if (seen) return 'duplicate' as const
      }

      // An early renewal adds to the time already paid for instead of
      // replacing it. A free trial's remaining days are not carried over.
      const now = new Date()
      const isPaidPlan = account.plan !== 'free' && !account.trialStartedAt
      const base = isPaidPlan && account.planExpiresAt && account.planExpiresAt > now
        ? new Date(account.planExpiresAt)
        : now
      const expiresAt = new Date(base)
      expiresAt.setDate(expiresAt.getDate() + billing.days)

      await tx.update(accounts)
        .set({ plan: billing.plan, planExpiresAt: expiresAt, trialStartedAt: null })
        .where(eq(accounts.id, accountId))

      await tx.insert(auditLogs).values({
        action:    'payment.paid',
        tableName: 'accounts',
        recordId:  accountId,
        oldData:   { plan: account.plan, planExpiresAt: account.planExpiresAt },
        newData:   { plan: billing.plan, planExpiresAt: expiresAt, paymentRef, amount: paidAmount },
      })
      return 'applied' as const
    })

    if (result === 'no-account') {
      console.error('[paymongo/webhook] account not found', { accountId })
    }
  }

  return NextResponse.json({ received: true })
}
