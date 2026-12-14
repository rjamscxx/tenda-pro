import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ db: {} }))

const { MCP_TOOLS, runMcpTool } = await import('./tools')

const venue = { id: '11111111-1111-4111-8111-111111111111', name: 'Kusina', timezone: 'Asia/Manila' } as never
const ctx = { accountId: 'a', venues: [venue] }

describe('Claude connector tools', () => {
  it('are all read-only with object schemas', () => {
    expect(MCP_TOOLS.length).toBeGreaterThanOrEqual(12)
    for (const t of MCP_TOOLS) {
      expect(t.name).toMatch(/^(get|list)_[a-z_]+$/)
      expect(t.inputSchema).toMatchObject({ type: 'object' })
      expect(t.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    }
  })
  it('lists venues without touching the database', async () => {
    const r = await runMcpTool('list_venues', {}, ctx)
    expect(r.error).toBeNull()
    expect(JSON.stringify(r.result)).toContain('Kusina')
  })
  it('refuses another account\'s venue', async () => {
    const r = await runMcpTool('get_menu', { venue_id: '22222222-2222-4222-8222-222222222222' }, ctx)
    expect(r.result.isError).toBe(true)
    expect(r.error).toBe('venue not found')
  })
  it('refuses unknown arguments and bad dates before any query', async () => {
    const extra = await runMcpTool('get_menu', { sql: 'select 1' }, ctx)
    expect(extra.result.isError).toBe(true)
    const bad = await runMcpTool('get_sales_summary', { start_date: '2026-02-30', end_date: '2026-03-01' }, ctx)
    expect(bad.result.isError).toBe(true)
  })
  it('refuses unknown tools', async () => {
    expect((await runMcpTool('delete_everything', {}, ctx)).result.isError).toBe(true)
  })
})
