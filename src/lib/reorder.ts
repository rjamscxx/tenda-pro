// Builds the reorder list: what's low or out of stock, how much to order,
// grouped by supplier, with a ready-to-send order message for each supplier.

export interface ReorderIngredient {
  id: string
  name: string
  unit: string
  stockQty: number
  lowStockThreshold: number
  costPerUnit: number          // cents
  supplierId?: string | null
  supplierName?: string | null
}

export interface ReorderLine {
  id: string
  name: string
  unit: string
  stockQty: number
  orderQty: number
  estCost: number              // cents
  out: boolean
}

export interface ReorderGroup {
  supplierId: string | null
  supplierName: string         // "No supplier" when unassigned
  lines: ReorderLine[]
  estTotal: number             // cents
}

/** Units that only come whole, so the order is rounded up to a whole number. */
const COUNT_UNITS = new Set(['pcs', 'pc', 'pack', 'packs', 'box', 'boxes', 'bottle', 'bottles', 'can', 'cans', 'tray', 'trays', 'sack', 'sacks', 'dozen', 'bag', 'bags', 'jar', 'jars', 'loaf', 'loaves'])

/**
 * Orders enough to bring stock back to twice the low-stock level, which gives
 * a buffer before the next alert. Returns 0 when nothing is needed.
 */
export function suggestedOrderQty(stockQty: number, lowStockThreshold: number, unit: string): number {
  if (!(lowStockThreshold > 0)) return 0
  const stock = Math.max(0, stockQty)
  if (stock > lowStockThreshold) return 0
  const need = lowStockThreshold * 2 - stock
  if (COUNT_UNITS.has(unit.trim().toLowerCase())) return Math.ceil(need)
  // Round up to 2 decimals so weights and volumes read cleanly (1.25 kg).
  return Math.ceil(need * 100 - 1e-9) / 100
}

export function buildReorderGroups(items: ReorderIngredient[]): ReorderGroup[] {
  const groups = new Map<string, ReorderGroup>()
  for (const i of items) {
    const orderQty = suggestedOrderQty(i.stockQty, i.lowStockThreshold, i.unit)
    if (orderQty <= 0) continue
    const key = i.supplierId ?? '__none__'
    if (!groups.has(key)) {
      groups.set(key, {
        supplierId: i.supplierId ?? null,
        supplierName: i.supplierId ? (i.supplierName ?? 'Supplier') : 'No supplier',
        lines: [],
        estTotal: 0,
      })
    }
    const g = groups.get(key)!
    const estCost = Math.round(orderQty * i.costPerUnit)
    g.lines.push({ id: i.id, name: i.name, unit: i.unit, stockQty: i.stockQty, orderQty, estCost, out: i.stockQty <= 0 })
    g.estTotal += estCost
  }
  for (const g of groups.values()) {
    g.lines.sort((a, b) => Number(b.out) - Number(a.out) || a.name.localeCompare(b.name))
  }
  // Named suppliers first (A–Z), unassigned items last.
  return [...groups.values()].sort((a, b) => {
    if (!a.supplierId !== !b.supplierId) return a.supplierId ? -1 : 1
    return a.supplierName.localeCompare(b.supplierName)
  })
}

function fmtQty(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
}

/** Plain-text order a supplier can read in a text message or chat. */
export function buildOrderMessage(group: ReorderGroup, venueName: string): string {
  const lines = group.lines.map(l => `- ${fmtQty(l.orderQty)} ${l.unit} ${l.name}`)
  return [
    `Hi${group.supplierId ? ` ${group.supplierName}` : ''}, order for ${venueName}:`,
    ...lines,
    'Please confirm the price and delivery date. Thank you!',
  ].join('\n')
}
