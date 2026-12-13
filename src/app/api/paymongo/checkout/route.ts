import { NextRequest, NextResponse } from 'next/server'
import { createCheckoutSession } from '@/lib/paymongo'
import { requireVenue } from '@/lib/queries/auth'
import { SITE_URL } from '@/lib/site'

// Falls back to the public site address, never localhost, so a missing
// variable can't send paying customers to a dead page after checkout.
const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || SITE_URL).replace(/\/+$/, '')

export async function POST(req: NextRequest) {
  const { account, authUser, dbUser } = await requireVenue()
  if (dbUser.role !== 'owner') {
    return NextResponse.json({ error: 'Only the business owner can change the plan.' }, { status: 403 })
  }
  const { searchParams } = new URL(req.url)
  const billing = searchParams.get('billing') === 'annual' ? 'annual' : 'monthly'

  try {
    const url = await createCheckoutSession({
      email: authUser.email ?? '',
      accountId: account.id,
      billing,
      successUrl: `${APP_URL}/settings?upgraded=1#plan`,
      cancelUrl: `${APP_URL}/settings#plan`,
    })
    return NextResponse.json({ url })
  } catch (err) {
    console.error('[paymongo/checkout]', err)
    return NextResponse.json({ error: 'Payment provider unavailable' }, { status: 503 })
  }
}
