import { describe, it, expect } from 'vitest'
import { suggestedOrderQty, buildReorderGroups, buildOrderMessage } from './reorder'

describe('suggestedOrderQty', () => {
  it('tops stock back up to twice the low-stock level', () => {
    expect(suggestedOrderQty(0.5, 1, 'kg')).toBe(1.5)
    expect(suggestedOrderQty(0, 2, 'L')).toBe(4)
  })

  it('orders nothing when stock is above the low level or no level is set', () => {
    expect(suggestedOrderQty(3, 1, 'kg')).toBe(0)
    expect(suggestedOrderQty(0, 0, 'kg')).toBe(0)
  })

  it('rounds counted items up to whole numbers', () => {
    expect(suggestedOrderQty(3, 6.5, 'pcs')).toBe(10)
  })

  it('treats negative stock as zero', () => {
    expect(suggestedOrderQty(-2, 5, 'pcs')).toBe(10)
  })
})

describe('buildReorderGroups', () => {
  const items = [
    { id: '1', name: 'Milk',  unit: 'L',   stockQty: 0,  lowStockThreshold: 2, costPerUnit: 9000, supplierId: 's1', supplierName: 'Dairy Co' },
    { id: '2', name: 'Beans', unit: 'kg',  stockQty: 5,  lowStockThreshold: 1, costPerUnit: 120000, supplierId: 's1', supplierName: 'Dairy Co' },
    { id: '3', name: 'Cups',  unit: 'pcs', stockQty: 10, lowStockThreshold: 50, costPerUnit: 300, supplierId: null, supplierName: null },
    { id: '4', name: 'Cream', unit: 'L',   stockQty: 1,  lowStockThreshold: 1, costPerUnit: 15000, supplierId: 's1', supplierName: 'Dairy Co' },
  ]

  it('keeps only items that need ordering, grouped by supplier with unassigned last', () => {
    const groups = buildReorderGroups(items)
    expect(groups.map(g => g.supplierName)).toEqual(['Dairy Co', 'No supplier'])
    expect(groups[0].lines.map(l => l.name)).toEqual(['Milk', 'Cream'])
    expect(groups[1].lines[0].orderQty).toBe(90)
  })

  it('estimates the cost from the last known price', () => {
    const [dairy] = buildReorderGroups(items)
    expect(dairy.estTotal).toBe(4 * 9000 + 1 * 15000)
  })

  it('writes an order message with every line', () => {
    const [dairy] = buildReorderGroups(items)
    const msg = buildOrderMessage(dairy, 'Grayscale Café')
    expect(msg).toContain('order for Grayscale Café')
    expect(msg).toContain('- 4 L Milk')
    expect(msg).toContain('- 1 L Cream')
  })
})
