import { NextRequest, NextResponse } from 'next/server'
import { authenticate, logToolCall, rateLimited } from '@/lib/mcp/store'
import { bearerToken } from '@/lib/mcp/tokens'
import { handlePayload, errorResult, RPC, SUPPORTED_PROTOCOL_VERSIONS, type RpcContext } from '@/lib/mcp/protocol'
import { MCP_TOOLS, runMcpTool } from '@/lib/mcp/tools'
import { NO_STORE, originOf, resourceMetadataUrl } from '@/lib/mcp/http'

/**
 * Tenda Pro's MCP server (Streamable HTTP, stateless, JSON replies). Claude
 * connects here with a token from OAuth or from Settings, and can only read
 * the connected owner's own businesses. See docs/claude-connector.md.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const MAX_BODY_BYTES = 64 * 1024

const INSTRUCTIONS = `Tenda Pro is a point-of-sale and back-office app for Filipino eateries. These tools read the owner's own business data and change nothing.
Amounts are in the business's currency (usually PHP, shown as ₱) in pesos, not centavos. Dates are the business's own calendar days, YYYY-MM-DD; call list_venues to see today's date there and the venue ids. When a question is vague ("this week"), pick a sensible range and say which one you used. Compare periods by calling a tool twice.`

function unauthorized(req: NextRequest, description: string) {
  return NextResponse.json(
    { jsonrpc: '2.0', id: null, error: { code: -32001, message: description } },
    {
      status: 401,
      headers: {
        ...NO_STORE,
        'WWW-Authenticate': `Bearer realm="tenda-pro", error="invalid_token", error_description="${description}", resource_metadata="${resourceMetadataUrl(originOf(req))}"`,
      },
    },
  )
}

export async function POST(req: NextRequest) {
  const version = req.headers.get('mcp-protocol-version')
  if (version && !(SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(version)) {
    return NextResponse.json(
      { jsonrpc: '2.0', id: null, error: { code: RPC.INVALID_REQUEST, message: `Unsupported MCP-Protocol-Version: ${version}` } },
      { status: 400, headers: NO_STORE },
    )
  }

  const auth = await authenticate(bearerToken(req.headers.get('authorization')))
  if (!auth.ok) {
    if (auth.reason === 'not_ready') {
      return NextResponse.json(
        { jsonrpc: '2.0', id: null, error: { code: RPC.INTERNAL_ERROR, message: 'The Claude connector needs a database update on this Tenda Pro server first.' } },
        { status: 503, headers: NO_STORE },
      )
    }
    return unauthorized(req, auth.reason === 'missing' ? 'Sign in to Tenda Pro to connect.' : 'This connection was revoked or has expired. Connect again.')
  }

  const length = Number(req.headers.get('content-length') ?? 0)
  if (length > MAX_BODY_BYTES) {
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: RPC.INVALID_REQUEST, message: 'Request too large.' } }, { status: 413, headers: NO_STORE })
  }
  let payload: unknown
  try {
    const text = await req.text()
    if (text.length > MAX_BODY_BYTES) {
      return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: RPC.INVALID_REQUEST, message: 'Request too large.' } }, { status: 413, headers: NO_STORE })
    }
    payload = JSON.parse(text)
  } catch {
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: RPC.PARSE_ERROR, message: 'Invalid JSON.' } }, { status: 400, headers: NO_STORE })
  }

  const ctx: RpcContext = {
    serverInfo: { name: 'tenda-pro', title: 'Tenda Pro', version: '1.0.0' },
    instructions: INSTRUCTIONS,
    tools: MCP_TOOLS,
    async callTool(name, args) {
      const started = Date.now()
      const log = (ok: boolean, error: string | null, venueId: string | null = null) => logToolCall({
        tokenId: auth.tokenId, accountId: auth.account.id, venueId, tool: name, ok, error, durationMs: Date.now() - started,
      })

      if (!auth.pro) {
        await log(false, 'not pro')
        return errorResult('The Claude connector is part of Tenda Pro. This account is on the free plan or its Pro plan has ended; renew it in Tenda Pro under Settings.')
      }
      const limited = await rateLimited(auth.tokenId, auth.account.id)
      if (limited) return errorResult(limited)

      try {
        const out = await runMcpTool(name, args, { accountId: auth.account.id, venues: auth.venues })
        await log(!out.error, out.error, out.venueId)
        return out.result
      } catch (e) {
        console.error('[mcp] tool failed', name, e)
        await log(false, 'server error')
        return errorResult('Tenda Pro could not look that up just now. Try again in a moment.')
      }
    },
  }

  const { status, body } = await handlePayload(payload, ctx)
  return body === undefined
    ? new NextResponse(null, { status, headers: NO_STORE })
    : NextResponse.json(body, { status, headers: NO_STORE })
}

// No server-sent event stream and no sessions: a stateless server says so
// with 405 (MCP Streamable HTTP).
export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
}

export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
}
