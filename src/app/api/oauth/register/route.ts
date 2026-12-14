import { NextRequest, NextResponse } from 'next/server'
import { checkRegistration } from '@/lib/mcp/oauth-params'
import { registerClient } from '@/lib/mcp/store'
import { NO_STORE, OPEN_CORS } from '@/lib/mcp/http'
import { isMissingTable } from '@/lib/queries/payments'

export const runtime = 'nodejs'

// Dynamic Client Registration (RFC 7591). Claude registers itself here before
// the first sign-in. Only Claude's own callback pages and loopback addresses
// are accepted as redirect addresses (see lib/mcp/tokens.ts).
export async function POST(req: NextRequest) {
  const text = await req.text().catch(() => '')
  if (text.length > 8 * 1024) {
    return NextResponse.json({ error: 'invalid_client_metadata', error_description: 'Too large.' }, { status: 400, headers: { ...NO_STORE, ...OPEN_CORS } })
  }
  let body: unknown
  try { body = JSON.parse(text) } catch { body = null }

  const checked = checkRegistration(body)
  if (!checked.ok) {
    return NextResponse.json({ error: checked.error, error_description: checked.description }, { status: 400, headers: { ...NO_STORE, ...OPEN_CORS } })
  }

  try {
    const client = await registerClient(checked.value)
    return NextResponse.json({
      client_id: client.clientId,
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
      client_name: client.clientName,
      redirect_uris: client.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }, { status: 201, headers: { ...NO_STORE, ...OPEN_CORS } })
  } catch (e) {
    if (isMissingTable(e)) {
      return NextResponse.json({ error: 'temporarily_unavailable', error_description: 'This Tenda Pro server needs a database update first.' }, { status: 503, headers: NO_STORE })
    }
    throw e
  }
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: OPEN_CORS })
}
