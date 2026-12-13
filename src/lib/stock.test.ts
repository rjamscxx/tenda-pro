import { describe, it, expect } from 'vitest'
import { qtyByDish } from './stock'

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
