/**
 * A small, stateless MCP server over Streamable HTTP: every POST carries one
 * JSON-RPC message (or, from older clients, a batch) and gets a plain JSON
 * reply. No sessions and no server-sent events, which suits a serverless
 * route. Kept free of database code so it can be tested on its own.
 */

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0]

export interface ToolDef {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations?: Record<string, unknown>
}

export interface ToolResult {
  content: { type: 'text'; text: string }[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

export interface RpcContext {
  serverInfo: { name: string; title?: string; version: string }
  instructions?: string
  tools: ToolDef[]
  callTool: (name: string, args: Record<string, unknown>) => Promise<ToolResult>
}

type Id = string | number | null

export const RPC = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const

function ok(id: Id, result: unknown) {
  return { jsonrpc: '2.0' as const, id, result }
}

function fail(id: Id, code: number, message: string) {
  return { jsonrpc: '2.0' as const, id, error: { code, message } }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function validId(v: unknown): v is string | number {
  return typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))
}

export function negotiateVersion(requested: unknown): string {
  return typeof requested === 'string' && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : LATEST_PROTOCOL_VERSION
}

/** Handles one JSON-RPC message. Notifications and responses get null (no reply). */
export async function handleMessage(msg: unknown, ctx: RpcContext): Promise<object | null> {
  if (!isObject(msg) || msg.jsonrpc !== '2.0') return fail(null, RPC.INVALID_REQUEST, 'Invalid JSON-RPC message.')

  // A response or a notification from the client: nothing to send back.
  if (!('method' in msg)) return null
  if (typeof msg.method !== 'string') return fail(null, RPC.INVALID_REQUEST, 'Invalid JSON-RPC message.')
  if (!('id' in msg)) return null
  if (!validId(msg.id)) return fail(null, RPC.INVALID_REQUEST, 'Invalid request id.')

  const id = msg.id
  const params = isObject(msg.params) ? msg.params : {}

  switch (msg.method) {
    case 'initialize':
      return ok(id, {
        protocolVersion: negotiateVersion(params.protocolVersion),
        capabilities: { tools: { listChanged: false } },
        serverInfo: ctx.serverInfo,
        ...(ctx.instructions ? { instructions: ctx.instructions } : {}),
      })

    case 'ping':
      return ok(id, {})

    case 'tools/list':
      return ok(id, { tools: ctx.tools })

    case 'tools/call': {
      const name = params.name
      if (typeof name !== 'string' || !ctx.tools.some(t => t.name === name)) {
        return fail(id, RPC.INVALID_PARAMS, `Unknown tool: ${String(name)}`)
      }
      if (params.arguments !== undefined && !isObject(params.arguments)) {
        return fail(id, RPC.INVALID_PARAMS, 'Tool arguments must be an object.')
      }
      try {
        return ok(id, await ctx.callTool(name, (params.arguments as Record<string, unknown>) ?? {}))
      } catch {
        return fail(id, RPC.INTERNAL_ERROR, 'The tool failed. Try again in a moment.')
      }
    }

    // Asked for by some clients even when not offered; empty answers are fine.
    case 'resources/list':
      return ok(id, { resources: [] })
    case 'resources/templates/list':
      return ok(id, { resourceTemplates: [] })
    case 'prompts/list':
      return ok(id, { prompts: [] })

    default:
      return fail(id, RPC.METHOD_NOT_FOUND, `Method not found: ${msg.method}`)
  }
}

export const MAX_BATCH = 20

/**
 * Handles a whole POST body. Returns the HTTP status and the JSON to send,
 * or no body (202) when the body held only notifications.
 */
export async function handlePayload(payload: unknown, ctx: RpcContext): Promise<{ status: number; body?: unknown }> {
  if (Array.isArray(payload)) {
    if (payload.length === 0 || payload.length > MAX_BATCH) {
      return { status: 400, body: fail(null, RPC.INVALID_REQUEST, `Send between 1 and ${MAX_BATCH} messages.`) }
    }
    const replies: object[] = []
    for (const m of payload) {
      const r = await handleMessage(m, ctx)
      if (r) replies.push(r)
    }
    return replies.length ? { status: 200, body: replies } : { status: 202 }
  }
  const r = await handleMessage(payload, ctx)
  return r ? { status: 200, body: r } : { status: 202 }
}

/** Every tool reply is JSON text, plus the same object as structured content. */
export function jsonResult(data: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
}

export function errorResult(message: string): ToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}
