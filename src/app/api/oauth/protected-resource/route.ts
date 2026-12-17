import { NextRequest, NextResponse } from 'next/server'
import { OPEN_CORS, originOf } from '@/lib/mcp/http'
import { SCOPE } from '@/lib/mcp/oauth-params'

// OAuth 2.0 Protected Resource Metadata (RFC 9728) for /api/mcp, served at
// /.well-known/oauth-protected-resource[/api/mcp] through a rewrite.
export function GET(req: NextRequest) {
  const origin = originOf(req)
  return NextResponse.json({
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'Tenda Pro',
  }, { headers: { ...OPEN_CORS, 'Cache-Control': 'public, max-age=3600' } })
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: OPEN_CORS })
}
