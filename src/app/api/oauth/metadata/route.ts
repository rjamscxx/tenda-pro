import { NextRequest, NextResponse } from 'next/server'
import { OPEN_CORS, originOf } from '@/lib/mcp/http'
import { SCOPE } from '@/lib/mcp/oauth-params'

// OAuth 2.0 Authorization Server Metadata (RFC 8414), served at
// /.well-known/oauth-authorization-server through a rewrite in next.config.ts.
export function GET(req: NextRequest) {
  const origin = originOf(req)
  return NextResponse.json({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [SCOPE],
    service_documentation: `${origin}/legal/terms`,
  }, { headers: { ...OPEN_CORS, 'Cache-Control': 'public, max-age=3600' } })
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: OPEN_CORS })
}
