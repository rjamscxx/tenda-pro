import { NextRequest, NextResponse } from 'next/server'
import { exchangeCode, refreshGrant } from '@/lib/mcp/store'
import { NO_STORE, OPEN_CORS } from '@/lib/mcp/http'
import { isMissingTable } from '@/lib/queries/payments'

export const runtime = 'nodejs'

const headers = { ...NO_STORE, ...OPEN_CORS }

function oauthError(error: string, description: string, status = 400) {
  return NextResponse.json({ error, error_description: description }, { status, headers })
}

/** Token endpoint: the authorization_code and refresh_token grants, public clients with PKCE. */
export async function POST(req: NextRequest) {
  let params: URLSearchParams
  const type = req.headers.get('content-type') ?? ''
  try {
    const text = await req.text()
    if (text.length > 8 * 1024) return oauthError('invalid_request', 'Too large.')
    if (type.includes('application/json')) {
      const json = JSON.parse(text) as Record<string, unknown>
      params = new URLSearchParams(Object.entries(json).filter(([, v]) => typeof v === 'string') as [string, string][])
    } else {
      params = new URLSearchParams(text)
    }
  } catch {
    return oauthError('invalid_request', 'Could not read the request.')
  }

  const grant = params.get('grant_type')
  if (grant !== 'authorization_code' && grant !== 'refresh_token') {
    return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token.')
  }
  const clientId = params.get('client_id')
  if (!clientId) return oauthError('invalid_client', 'client_id is required.', 401)

  try {
    if (grant === 'authorization_code') {
      const code = params.get('code')
      const verifier = params.get('code_verifier')
      if (!code || !verifier) return oauthError('invalid_request', 'code and code_verifier are required.')
      const out = await exchangeCode({ code, clientId, redirectUri: params.get('redirect_uri'), verifier })
      return 'error' in out ? oauthError(out.error, out.error_description) : NextResponse.json(out, { headers })
    }
    if (grant === 'refresh_token') {
      const refresh = params.get('refresh_token')
      if (!refresh) return oauthError('invalid_request', 'refresh_token is required.')
      const out = await refreshGrant({ refreshToken: refresh, clientId })
      return 'error' in out ? oauthError(out.error, out.error_description) : NextResponse.json(out, { headers })
    }
    return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token.')
  } catch (e) {
    if (isMissingTable(e)) return oauthError('temporarily_unavailable', 'This Tenda Pro server needs a database update first.', 503)
    throw e
  }
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: OPEN_CORS })
}
