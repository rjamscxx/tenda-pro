import { describe, it, expect } from 'vitest'
import { buildDemoBusiness, manilaDate } from './business'

let n = 0
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const now = new Date('2026-12-13T10:30:00Z') // 6:30 PM in Manila
const build = (seed = 1) => buildDemoBusiness({ venueId: 'v1', userId: 'u1', now, days: 30, seed, uuid })

describe('buildDemoBusiness', () => {
  it('is repeatable for the same seed', () => {
    n = 0; const a = build()
    n = 0; const b = build()
    expect(b.sales.map(s => s.total)).toEqual(a.sales.map(s => s.total))
    expect(b.expenses.length).toBe(a.expenses.length)
  })

  it('keeps every sale inside the window and never in the future', () => {
    const { sales } = build()
    expect(sales.length).toBeGreaterThan(600)
    for (const s of sales) {
      expect(s.soldAt.getTime()).toBeLessThanOrEqual(now.getTime())
      expect(manilaDate(s.soldAt) >= '2026-11-14').toBe(true)
    }
  })

  it('makes each sale total match its items, less any senior or PWD discount', () => {
    const { sales, saleItems, saleAdjustments } = build()
    const sum = new Map<string, number>()
    for (const i of saleItems) sum.set(i.saleId, (sum.get(i.saleId) ?? 0) + i.qty * i.unitPrice)
    const adj = new Map(saleAdjustments.map(a => [a.saleId, a]))
    for (const s of sales) {
      const a = adj.get(s.id)
      if (!a) { expect(sum.get(s.id)).toBe(s.total); continue }
      expect(a.subtotal).toBe(sum.get(s.id))
      expect(s.total).toBe(a.subtotal - a.statutoryDiscount)
    }
  })

  it('gives a few paid dine-in tables a senior or PWD discount on one share', () => {
    const { sales, saleAdjustments, salePayments } = build()
    expect(saleAdjustments.length).toBeGreaterThan(5)
    const byId = new Map(sales.map(s => [s.id, s]))
    const paid = new Map<string, number>()
    for (const p of salePayments) paid.set(p.saleId, (paid.get(p.saleId) ?? 0) + p.amount)
    for (const a of saleAdjustments) {
      const s = byId.get(a.saleId)!
      expect(s.channel).toBe('dine_in')
      expect(s.isPaid).toBe(true)
      expect(['senior', 'pwd']).toContain(a.kind)
      expect(a.qualified).toBe(1)
      expect(a.statutoryDiscount).toBe(Math.round(Math.round(a.subtotal / a.diners) * 0.2))
      expect(a.holderName).toBeTruthy()
      expect(a.holderIdNumber).toBeTruthy()
      expect(paid.get(a.saleId)).toBe(s.total)
    }
  })

  it('links every recipe and sale item to a dish and ingredient that exist', () => {
    const b = build()
    const dishIds = new Set(b.dishes.map(d => d.id))
    const ingIds = new Set(b.ingredients.map(i => i.id))
    for (const r of b.recipeItems) { expect(dishIds.has(r.dishId)).toBe(true); expect(ingIds.has(r.ingredientId)).toBe(true) }
    for (const i of b.saleItems) expect(dishIds.has(i.dishId)).toBe(true)
  })

  it('has some low-stock ingredients and open tabs to show', () => {
    const b = build()
    const low = b.ingredients.filter(i => Number(i.stockQty) <= Number(i.lowStockThreshold))
    expect(low.length).toBeGreaterThanOrEqual(3)
    expect(b.sales.some(s => !s.isPaid)).toBe(true)
  })

  it('keeps one shift per employee per day and a balanced payroll', () => {
    const b = build()
    const keys = b.shifts.map(s => `${s.employeeId}:${s.shiftDate}`)
    expect(new Set(keys).size).toBe(keys.length)
    for (const run of b.payrollRuns) {
      const items = b.payrollItems.filter(i => i.payrollRunId === run.id)
      expect(items.reduce((s, i) => s + i.netPay, 0)).toBe(run.totalNet)
      expect(run.totalGross - run.totalDeductions).toBe(run.totalNet)
    }
  })

  it('marks suppliers and expenses as sample data', () => {
    const b = build()
    expect(b.suppliers.every(s => s.notes.includes('Sample data'))).toBe(true)
    expect(b.expenses.every(e => e.note.includes('Sample data'))).toBe(true)
  })

  it('records one payment per paid sale and none for open tabs', () => {
    const { sales, salePayments } = build()
    const bySale = new Map(salePayments.map(p => [p.saleId, p]))
    expect(salePayments.length).toBe(sales.filter(s => s.isPaid).length)
    for (const s of sales) {
      const p = bySale.get(s.id)
      if (!s.isPaid) { expect(p).toBeUndefined(); continue }
      expect(p!.amount).toBe(s.total)
      expect(p!.paidAt.getTime()).toBeGreaterThanOrEqual(s.soldAt.getTime())
      expect(p!.paidAt.getTime()).toBeLessThanOrEqual(now.getTime())
    }
    const methods = new Set(salePayments.map(p => p.method))
    for (const m of ['cash', 'gcash', 'maya', 'card', 'other']) expect(methods.has(m as never)).toBe(true)
  })

  it('numbers every sale in the order it was rung up, with no gaps', () => {
    const { sales, saleReceipts, receiptCounter, businessProfile } = build()
    expect(saleReceipts.length).toBe(sales.length)
    expect(saleReceipts.map(r => r.number)).toEqual(sales.map((_, i) => i + 1))
    for (let i = 1; i < saleReceipts.length; i++) {
      expect(saleReceipts[i].issuedAt.getTime()).toBeGreaterThanOrEqual(saleReceipts[i - 1].issuedAt.getTime())
    }
    expect(new Set(saleReceipts.map(r => r.saleId)).size).toBe(sales.length)
    expect(receiptCounter.lastNumber).toBe(sales.length)
    expect(businessProfile.ptuNumber).toBeNull()
  })

  it('keeps a week of drawer counts that add up', () => {
    const { dayCloses } = build()
    expect(dayCloses.length).toBe(6)
    for (const c of dayCloses) {
      expect(c.expectedCash).toBe(c.openingFloat + c.cashSales - c.cashOut)
      expect(c.difference).toBe(c.countedCash - c.expectedCash)
      expect(c.cashSales).toBe(c.paymentTotals.cash)
      expect(c.businessDate < '2026-12-13').toBe(true)
    }
  })
})
