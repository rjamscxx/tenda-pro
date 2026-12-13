import { describe, it, expect } from 'vitest'
import { qtyByDish, netStockChange, sumRecipeCost } from './stock'

describe('qtyByDish', () => {
  it('adds up the same dish across several lines', () => {
    const m = qtyByDish([
      { dishId: 'a', qty: 2 },
      { dishId: 'b', qty: 1 },
      { dishId: 'a', qty: 3 },
    ])
    expect(m.get('a')).toBe(5)
    expect(m.get('b')).toBe(1)
  })

  it('skips lines whose dish was deleted', () => {
    const m = qtyByDish([{ dishId: null, qty: 4 }, { dishId: 'a', qty: 1 }])
    expect(m.size).toBe(1)
  })
})

describe('netStockChange', () => {
  it('puts back old usage and takes out new usage', () => {
    const net = netStockChange(new Map([['rice', 2], ['egg', 1]]), new Map([['rice', 3], ['oil', 0.5]]))
    expect(net.get('rice')).toBe(-1)
    expect(net.get('egg')).toBe(1)
    expect(net.get('oil')).toBe(-0.5)
  })

  it('leaves out ingredients whose usage did not change', () => {
    const net = netStockChange(new Map([['rice', 2]]), new Map([['rice', 2]]))
    expect(net.size).toBe(0)
  })
})

describe('sumRecipeCost', () => {
  it('adds each ingredient line and rounds once per dish', () => {
    const out = sumRecipeCost([
      { dishId: 'a', qty: '0.25', costPerUnit: 10 },   // 2.5
      { dishId: 'a', qty: '0.25', costPerUnit: 10 },   // 2.5 → 5, not 3 + 3
      { dishId: 'b', qty: 2, costPerUnit: 40 },
    ])
    expect(out.get('a')).toBe(5)
    expect(out.get('b')).toBe(80)
  })
  it('never goes below zero and skips dishes with no recipe', () => {
    const out = sumRecipeCost([{ dishId: 'x', qty: '-1', costPerUnit: 5 }])
    expect(out.get('x')).toBe(0)
    expect(out.has('y')).toBe(false)
  })
})
