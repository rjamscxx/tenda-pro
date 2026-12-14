import { describe, expect, it, vi } from 'vitest'
import { handlePayload, jsonResult, LATEST_PROTOCOL_VERSION, negotiateVersion, RPC, type RpcContext } from './protocol'

function ctx(callTool: RpcContext['callTool'] = async () => jsonResult({ ok: true })): RpcContext {
  return {
    serverInfo: { name: 'tenda-pro', version: '1' },
    instructions: 'hi',
    tools: [{ name: 'list_venues', title: 'List', description: 'd', inputSchema: { type: 'object' } }],
    callTool,
  }
}
const req = (method: string, params?: object, id: number | string = 1) => ({ jsonrpc: '2.0', id, method, params })

describe('MCP protocol', () => {
  it('negotiates the version', () => {
    expect(negotiateVersion('2025-06-18')).toBe('2025-06-18')
    expect(negotiateVersion('1999-01-01')).toBe(LATEST_PROTOCOL_VERSION)
  })
  it('answers initialize, ping and tools/list', async () => {
    const init = await handlePayload(req('initialize', { protocolVersion: '2025-03-26' }), ctx())
    expect(init.status).toBe(200)
    expect(init.body).toMatchObject({ id: 1, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, instructions: 'hi' } })
    expect((await handlePayload(req('ping'), ctx())).body).toMatchObject({ result: {} })
    expect((await handlePayload(req('tools/list'), ctx())).body).toMatchObject({ result: { tools: [{ name: 'list_venues' }] } })
  })
  it('returns 202 for notifications', async () => {
    expect(await handlePayload({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx())).toEqual({ status: 202 })
  })
  it('calls known tools only', async () => {
    const call = vi.fn(async () => jsonResult({ n: 1 }))
    const r = await handlePayload(req('tools/call', { name: 'list_venues', arguments: { a: 1 } }), ctx(call))
    expect(call).toHaveBeenCalledWith('list_venues', { a: 1 })
    expect(r.body).toMatchObject({ result: { structuredContent: { n: 1 } } })
    const bad = await handlePayload(req('tools/call', { name: 'drop_tables' }), ctx(call))
    expect(bad.body).toMatchObject({ error: { code: RPC.INVALID_PARAMS } })
    expect(call).toHaveBeenCalledTimes(1)
  })
  it('hides internal errors', async () => {
    const r = await handlePayload(req('tools/call', { name: 'list_venues' }), ctx(async () => { throw new Error('password=secret') }))
    expect(JSON.stringify(r.body)).not.toContain('secret')
    expect(r.body).toMatchObject({ error: { code: RPC.INTERNAL_ERROR } })
  })
  it('rejects bad messages and unknown methods', async () => {
    expect((await handlePayload({ id: 1, method: 'ping' }, ctx())).body).toMatchObject({ error: { code: RPC.INVALID_REQUEST } })
    expect((await handlePayload(req('sampling/createMessage'), ctx())).body).toMatchObject({ error: { code: RPC.METHOD_NOT_FOUND } })
  })
  it('limits batches', async () => {
    expect((await handlePayload([], ctx())).status).toBe(400)
    expect((await handlePayload(Array.from({ length: 21 }, (_, i) => req('ping', {}, i)), ctx())).status).toBe(400)
    const two = await handlePayload([req('ping', {}, 1), req('ping', {}, 2)], ctx())
    expect(Array.isArray(two.body) && two.body.length).toBe(2)
  })
})
