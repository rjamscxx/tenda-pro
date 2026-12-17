// Sample business: "Kusina ni Aling Nena", a Filipino carinderia.
//
// Pure, deterministic data builder. Given a venue id, a clock and a seed it
// returns plain rows for every table, with ids already assigned, so the same
// inputs always give the same business. Nothing here touches the database;
// src/lib/demo/seed.ts inserts the rows.
//
// Everything is clearly sample data: suppliers, phones and people are made up,
// and the venue created by scripts/seed-demo.ts is named "(Sample)".

import { PAYMENT_METHODS, type PaymentMethod } from '@/lib/payments'
import { computeBill } from '@/lib/discounts'
import { SHIFT_TYPES, hourlyRateCents, computeGrossPayCents, type ShiftTypeKey, type ShiftStatusKey } from '@/app/(dashboard)/shifts/lib'

export const SAMPLE_VENUE_NAME = 'Kusina ni Aling Nena (Sample)'
export const SAMPLE_NOTE = 'Sample data'

type Channel = 'dine_in' | 'takeout' | 'delivery' | 'other'
type ExpenseCategory = 'ingredients' | 'labor' | 'rent' | 'utilities' | 'marketing' | 'other'
type WasteReason = 'spoilage' | 'overcooked' | 'dropped' | 'expired' | 'other'

// ── Catalog ───────────────────────────────────────────────────────────────────

interface SupplierDef { key: string; name: string; contactName: string; phone: string; notes: string }
const SUPPLIERS: SupplierDef[] = [
  { key: 'meat',  name: "Mang Ben's Meat Stall",    contactName: 'Ben Castillo',  phone: '0917 555 0101', notes: 'Pork, chicken, beef. Order before 6 AM for same-day.' },
  { key: 'fish',  name: 'Bangus ni Kuya Dodong',    contactName: 'Dodong Ramos',  phone: '0918 555 0102', notes: 'Fresh bangus Tue, Thu, Sat.' },
  { key: 'gulay', name: 'Aling Cora Gulayan',       contactName: 'Cora Medina',   phone: '0919 555 0103', notes: 'Vegetables and calamansi. Cash only.' },
  { key: 'dry',   name: 'Sari-Mart Wholesale',      contactName: 'Store counter', phone: '0920 555 0104', notes: 'Rice, oil, sauces, noodles. Delivers on orders over 5,000.' },
  { key: 'drink', name: 'Barangay Drinks Depot',    contactName: 'Tess Garcia',   phone: '0921 555 0105', notes: 'Soft drinks and bottled water by the case.' },
]

interface IngredientDef {
  key: string; name: string; unit: string; costPeso: number
  stock: number; low: number; supplier: string
}
// Prices are typical Metro Manila market prices in late 2026, in pesos.
// A few stocks sit at or below their low mark on purpose so the reorder list
// and low-stock alerts have something to show.
const INGREDIENTS: IngredientDef[] = [
  { key: 'liempo',    name: 'Pork Belly (Liempo)',     unit: 'kg',  costPeso: 380,  stock: 6,    low: 3,    supplier: 'meat'  },
  { key: 'kasim',     name: 'Pork Kasim',              unit: 'kg',  costPeso: 320,  stock: 5,    low: 3,    supplier: 'meat'  },
  { key: 'chicken',   name: 'Chicken (cut-ups)',       unit: 'kg',  costPeso: 210,  stock: 8,    low: 3,    supplier: 'meat'  },
  { key: 'beef',      name: 'Beef Brisket',            unit: 'kg',  costPeso: 480,  stock: 2.5,  low: 3,    supplier: 'meat'  },
  { key: 'tocino',    name: 'Pork Tocino',             unit: 'kg',  costPeso: 300,  stock: 3,    low: 1,    supplier: 'meat'  },
  { key: 'longga',    name: 'Longganisa',              unit: 'pcs', costPeso: 12,   stock: 90,   low: 30,   supplier: 'meat'  },
  { key: 'bangus',    name: 'Bangus (milkfish)',       unit: 'kg',  costPeso: 220,  stock: 4,    low: 2,    supplier: 'fish'  },
  { key: 'egg',       name: 'Eggs',                    unit: 'pcs', costPeso: 9,    stock: 24,   low: 30,   supplier: 'dry'   },
  { key: 'rice',      name: 'Rice (well-milled)',      unit: 'kg',  costPeso: 52,   stock: 45,   low: 20,   supplier: 'dry'   },
  { key: 'garlic',    name: 'Garlic',                  unit: 'kg',  costPeso: 140,  stock: 0.4,  low: 1,    supplier: 'gulay' },
  { key: 'onion',     name: 'Red Onion',               unit: 'kg',  costPeso: 160,  stock: 3,    low: 1,    supplier: 'gulay' },
  { key: 'tomato',    name: 'Tomato',                  unit: 'kg',  costPeso: 80,   stock: 3,    low: 1,    supplier: 'gulay' },
  { key: 'calamansi', name: 'Calamansi',               unit: 'kg',  costPeso: 100,  stock: 0,    low: 0.5,  supplier: 'gulay' },
  { key: 'kangkong',  name: 'Kangkong',                unit: 'pcs', costPeso: 20,   stock: 12,   low: 6,    supplier: 'gulay' },
  { key: 'gulay',     name: 'Mixed Vegetables (sitaw, talong, kalabasa)', unit: 'kg', costPeso: 90, stock: 7, low: 3, supplier: 'gulay' },
  { key: 'cabbage',   name: 'Cabbage',                 unit: 'kg',  costPeso: 70,   stock: 4,    low: 1,    supplier: 'gulay' },
  { key: 'carrot',    name: 'Carrots',                 unit: 'kg',  costPeso: 90,   stock: 2,    low: 1,    supplier: 'gulay' },
  { key: 'saba',      name: 'Saba Banana',             unit: 'pcs', costPeso: 5,    stock: 40,   low: 20,   supplier: 'gulay' },
  { key: 'soy',       name: 'Soy Sauce',               unit: 'L',   costPeso: 70,   stock: 6,    low: 2,    supplier: 'dry'   },
  { key: 'vinegar',   name: 'Cane Vinegar',            unit: 'L',   costPeso: 50,   stock: 5,    low: 2,    supplier: 'dry'   },
  { key: 'oil',       name: 'Cooking Oil',             unit: 'L',   costPeso: 110,  stock: 8,    low: 4,    supplier: 'dry'   },
  { key: 'sinigang',  name: 'Sinigang Mix (sachet)',   unit: 'pcs', costPeso: 20,   stock: 5,    low: 10,   supplier: 'dry'   },
  { key: 'canton',    name: 'Pancit Canton Noodles',   unit: 'kg',  costPeso: 130,  stock: 4,    low: 2,    supplier: 'dry'   },
  { key: 'bihon',     name: 'Bihon Noodles',           unit: 'kg',  costPeso: 110,  stock: 3,    low: 2,    supplier: 'dry'   },
  { key: 'peanut',    name: 'Peanut Butter',           unit: 'kg',  costPeso: 180,  stock: 1.5,  low: 1,    supplier: 'dry'   },
  { key: 'wrapper',   name: 'Lumpia Wrapper',          unit: 'pcs', costPeso: 2,    stock: 100,  low: 40,   supplier: 'dry'   },
  { key: 'brownsug',  name: 'Brown Sugar',             unit: 'kg',  costPeso: 80,   stock: 4,    low: 1,    supplier: 'dry'   },
  { key: 'sago',      name: 'Sago Pearls',             unit: 'kg',  costPeso: 120,  stock: 2,    low: 0.5,  supplier: 'dry'   },
  { key: 'gulaman',   name: 'Gulaman Bars',            unit: 'pcs', costPeso: 15,   stock: 10,   low: 5,    supplier: 'dry'   },
  { key: 'evap',      name: 'Evaporated Milk',         unit: 'L',   costPeso: 90,   stock: 2,    low: 1,    supplier: 'dry'   },
  { key: 'softdrink', name: 'Soft Drink (can)',        unit: 'pcs', costPeso: 38,   stock: 48,   low: 24,   supplier: 'drink' },
  { key: 'water',     name: 'Bottled Water (500 mL)',  unit: 'pcs', costPeso: 12,   stock: 36,   low: 24,   supplier: 'drink' },
  { key: 'container', name: 'Takeout Containers',      unit: 'pcs', costPeso: 6,    stock: 40,   low: 100,  supplier: 'dry'   },
]

type Slot = 'breakfast' | 'lunch' | 'merienda' | 'dinner'
interface DishDef {
  key: string; name: string; category: string; pricePeso: number; description: string
  recipe: [string, number][]
  // How likely the dish is ordered in each part of the day (relative weights).
  pop: Partial<Record<Slot, number>>
  isActive?: boolean
}
const DISHES: DishDef[] = [
  { key: 'adobo',     name: 'Adobong Baboy',     category: 'Ulam',    pricePeso: 120, description: 'Pork kasim braised in soy, vinegar and garlic.',
    recipe: [['kasim', 0.1], ['soy', 0.02], ['vinegar', 0.02], ['garlic', 0.01], ['oil', 0.01]], pop: { lunch: 9, dinner: 8 } },
  { key: 'chadobo',   name: 'Chicken Adobo',     category: 'Ulam',    pricePeso: 110, description: 'Classic chicken adobo, saucy and garlicky.',
    recipe: [['chicken', 0.15], ['soy', 0.02], ['vinegar', 0.02], ['garlic', 0.01]], pop: { lunch: 8, dinner: 7 } },
  { key: 'sinigang',  name: 'Sinigang na Baboy', category: 'Ulam',    pricePeso: 170, description: 'Sour tamarind soup with liempo and kangkong.',
    recipe: [['liempo', 0.1], ['sinigang', 0.5], ['kangkong', 0.3], ['tomato', 0.05], ['onion', 0.03], ['gulay', 0.08]], pop: { lunch: 7, dinner: 8 } },
  { key: 'bistek',    name: 'Bistek Tagalog',    category: 'Ulam',    pricePeso: 150, description: 'Beef in soy and calamansi with onion rings.',
    recipe: [['beef', 0.1], ['soy', 0.03], ['calamansi', 0.03], ['onion', 0.05]], pop: { lunch: 4, dinner: 5 } },
  { key: 'karekare',  name: 'Kare-Kare',         category: 'Ulam',    pricePeso: 180, description: 'Beef and vegetables in peanut sauce, with bagoong.',
    recipe: [['beef', 0.15], ['peanut', 0.05], ['gulay', 0.1]], pop: { lunch: 3, dinner: 5 } },
  { key: 'lechon',    name: 'Lechon Kawali',     category: 'Ulam',    pricePeso: 160, description: 'Crispy deep-fried pork belly with liver sauce.',
    recipe: [['liempo', 0.15], ['oil', 0.05]], pop: { lunch: 6, dinner: 7 } },
  { key: 'bangus',    name: 'Daing na Bangus',   category: 'Ulam',    pricePeso: 140, description: 'Vinegar-marinated milkfish, fried golden.',
    recipe: [['bangus', 0.25], ['vinegar', 0.02], ['garlic', 0.01], ['oil', 0.03]], pop: { breakfast: 3, lunch: 4, dinner: 3 } },
  { key: 'pinakbet',  name: 'Pinakbet',          category: 'Ulam',    pricePeso: 90,  description: 'Mixed vegetables with a little pork.',
    recipe: [['gulay', 0.15], ['liempo', 0.03], ['tomato', 0.05], ['onion', 0.03]], pop: { lunch: 4, dinner: 3 } },
  { key: 'tapsilog',  name: 'Tapsilog',          category: 'Silog',   pricePeso: 130, description: 'Beef tapa, garlic rice and fried egg.',
    recipe: [['beef', 0.07], ['rice', 0.15], ['egg', 1], ['garlic', 0.01], ['oil', 0.02]], pop: { breakfast: 9, lunch: 2, dinner: 2 } },
  { key: 'longsilog', name: 'Longsilog',         category: 'Silog',   pricePeso: 110, description: 'Longganisa, garlic rice and fried egg.',
    recipe: [['longga', 2], ['rice', 0.15], ['egg', 1], ['garlic', 0.01]], pop: { breakfast: 8, lunch: 2, dinner: 1 } },
  { key: 'tocilog',   name: 'Tocilog',           category: 'Silog',   pricePeso: 120, description: 'Sweet pork tocino, garlic rice and fried egg.',
    recipe: [['tocino', 0.1], ['rice', 0.15], ['egg', 1]], pop: { breakfast: 7, lunch: 2, dinner: 1 } },
  { key: 'canton',    name: 'Pancit Canton',     category: 'Noodles', pricePeso: 110, description: 'Stir-fried egg noodles with chicken and vegetables.',
    recipe: [['canton', 0.12], ['cabbage', 0.05], ['carrot', 0.03], ['chicken', 0.05], ['soy', 0.01]], pop: { lunch: 3, merienda: 6, dinner: 2 } },
  { key: 'bihon',     name: 'Pancit Bihon',      category: 'Noodles', pricePeso: 100, description: 'Rice noodles with chicken and vegetables.',
    recipe: [['bihon', 0.1], ['cabbage', 0.05], ['carrot', 0.03], ['chicken', 0.05]], pop: { lunch: 2, merienda: 5, dinner: 1 } },
  { key: 'turon',     name: 'Turon (2 pcs)',     category: 'Merienda', pricePeso: 50, description: 'Banana spring rolls with caramelized sugar.',
    recipe: [['saba', 2], ['wrapper', 2], ['brownsug', 0.02], ['oil', 0.02]], pop: { merienda: 8, lunch: 1 } },
  { key: 'sago',      name: "Sago't Gulaman",    category: 'Drinks',  pricePeso: 35,  description: 'Brown sugar drink with sago and gulaman.',
    recipe: [['sago', 0.02], ['gulaman', 0.5], ['brownsug', 0.03]], pop: { lunch: 4, merienda: 6, dinner: 2 } },
  { key: 'rice',      name: 'Extra Rice',        category: 'Rice',    pricePeso: 20,  description: 'One cup of steamed rice.',
    recipe: [['rice', 0.15]], pop: {} },
  { key: 'garlicrice',name: 'Garlic Rice',       category: 'Rice',    pricePeso: 30,  description: 'One cup of garlic fried rice.',
    recipe: [['rice', 0.15], ['garlic', 0.01], ['oil', 0.005]], pop: {} },
  { key: 'softdrink', name: 'Soft Drink (can)',  category: 'Drinks',  pricePeso: 65,  description: 'Cold canned soft drink.',
    recipe: [['softdrink', 1]], pop: {} },
  { key: 'water',     name: 'Bottled Water',     category: 'Drinks',  pricePeso: 25,  description: '500 mL bottled water.',
    recipe: [['water', 1]], pop: {} },
  { key: 'halohalo',  name: 'Halo-Halo',         category: 'Merienda', pricePeso: 95, description: 'Summer special. Back in March.',
    recipe: [['saba', 1], ['sago', 0.02], ['gulaman', 0.3], ['evap', 0.05], ['brownsug', 0.02]], pop: {}, isActive: false },
]

interface EmployeeDef { key: string; fullName: string; role: string; payType: 'daily' | 'monthly'; payPeso: number; startDaysAgo: number; phone: string; shift: ShiftTypeKey; offDay: number }
// NCR daily minimum wage is about 695 pesos; cooks earn a little more.
const EMPLOYEES: EmployeeDef[] = [
  { key: 'rosa',  fullName: 'Rosa Aquino',      role: 'Head Cook',  payType: 'monthly', payPeso: 24000, startDaysAgo: 900, phone: '0917 555 0201', shift: 'opening', offDay: 0 },
  { key: 'jun',   fullName: 'Jun Mercado',      role: 'Cook',       payType: 'daily',   payPeso: 800,   startDaysAgo: 400, phone: '0917 555 0202', shift: 'closing', offDay: 1 },
  { key: 'grace', fullName: 'Grace Villanueva', role: 'Cashier',    payType: 'daily',   payPeso: 700,   startDaysAgo: 300, phone: '0917 555 0203', shift: 'mid',     offDay: 2 },
  { key: 'mark',  fullName: 'Mark Bautista',    role: 'Kitchen Helper', payType: 'daily', payPeso: 695, startDaysAgo: 60, phone: '0917 555 0205', shift: 'closing', offDay: 4 },
]

const OPENING_CHECKLIST = [
  'Turn on LPG and check for leaks',
  'Cook the first batch of rice',
  'Set out the ulam trays with labels and prices',
  'Wipe tables and set out condiments (toyo, suka, sili)',
  'Count the starting cash in the drawer',
  'Check the ice and cold drinks',
]
const CLOSING_CHECKLIST = [
  'Log leftover ulam as waste or staff meal',
  'Store meat and vegetables in the freezer and chiller',
  'Turn off the LPG at the tank',
  'Wash pots, trays and utensils',
  'Count the cash and match it to the day\'s sales',
  'Take out the trash and lock up',
]

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Small seeded PRNG (mulberry32) so the sample business is repeatable. */
// Made-up card holders for the sample's senior and PWD sales.
const SENIOR_HOLDERS: [string, string][] = [
  ['Remedios Santos', 'SC-2019-04417'], ['Ernesto Dela Cruz', 'SC-2017-11802'],
  ['Corazon Reyes', 'SC-2021-00953'], ['Teodoro Bautista', 'SC-2016-07320'],
]
const PWD_HOLDERS: [string, string][] = [
  ['Jomar Villanueva', 'PWD-0000-1183'], ['Kristine Mendoza', 'PWD-0000-2671'],
]

export function makeRng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    chance: (p: number) => next() < p,
    pick: <T,>(items: T[]) => items[Math.floor(next() * items.length)],
    weighted: <T,>(items: [T, number][]) => {
      const total = items.reduce((s, [, w]) => s + w, 0)
      let r = next() * total
      for (const [item, w] of items) { r -= w; if (r < 0) return item }
      return items[items.length - 1][0]
    },
  }
}

const MANILA_OFFSET_H = 8 // Asia/Manila is UTC+8 with no daylight saving

/** Manila calendar date (YYYY-MM-DD) for an instant. */
export function manilaDate(d: Date): string {
  return new Date(d.getTime() + MANILA_OFFSET_H * 3600_000).toISOString().slice(0, 10)
}

/** The instant for a Manila-local date plus hour and minute. */
function manilaInstant(isoDate: string, hour: number, minute: number): Date {
  const [y, m, day] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day, hour - MANILA_OFFSET_H, minute))
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function dayOfWeek(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

const cents = (peso: number) => Math.round(peso * 100)
const qtyStr = (n: number) => String(Math.round(n * 10000) / 10000)

// ── Builder ───────────────────────────────────────────────────────────────────

export interface BuildOptions {
  venueId: string
  /** Owner's user id, stamped on sales and expenses. Optional. */
  userId?: string | null
  /** The "current" time. Sales run up to this moment. */
  now: Date
  /** How many days of history, including today. */
  days: number
  seed?: number
  /** Id generator; defaults to crypto.randomUUID. */
  uuid?: () => string
}

export function buildDemoBusiness(opts: BuildOptions) {
  const { venueId, now, days } = opts
  const userId = opts.userId ?? null
  const uuid = opts.uuid ?? (() => crypto.randomUUID())
  const rng = makeRng(opts.seed ?? 20261213)
  const today = manilaDate(now)
  const firstDay = addDays(today, -(days - 1))

  // Suppliers and ingredients
  const supplierId = new Map<string, string>()
  const suppliers = SUPPLIERS.map(s => {
    const id = uuid(); supplierId.set(s.key, id)
    return { id, venueId, name: s.name, contactName: s.contactName, phone: s.phone, notes: `${s.notes} (${SAMPLE_NOTE})` }
  })

  const ingredientById = new Map<string, { id: string; costPerUnit: number; def: IngredientDef }>()
  const ingredients = INGREDIENTS.map(i => {
    const id = uuid()
    const costPerUnit = cents(i.costPeso)
    ingredientById.set(i.key, { id, costPerUnit, def: i })
    return {
      id, venueId, supplierId: supplierId.get(i.supplier) ?? null,
      name: i.name, unit: i.unit, costPerUnit,
      stockQty: qtyStr(i.stock), lowStockThreshold: qtyStr(i.low),
    }
  })

  // Dishes, recipes and the cost of one serving
  const dishInfo = new Map<string, { id: string; price: number; cost: number; def: DishDef }>()
  const dishes = DISHES.map(d => {
    const id = uuid()
    const cost = Math.round(d.recipe.reduce((sum, [key, q]) => sum + q * (ingredientById.get(key)!.costPerUnit), 0))
    dishInfo.set(d.key, { id, price: cents(d.pricePeso), cost, def: d })
    return { id, venueId, name: d.name, description: d.description, category: d.category, price: cents(d.pricePeso), isActive: d.isActive ?? true }
  })
  const recipeItems = DISHES.flatMap(d => d.recipe.map(([key, q]) => ({
    id: uuid(), dishId: dishInfo.get(d.key)!.id, ingredientId: ingredientById.get(key)!.id, qty: qtyStr(q),
  })))

  // Sales
  const SLOT_HOURS: [Slot, number, number, number][] = [
    // slot, first hour, last hour, share of the day's orders
    ['breakfast', 7, 9, 0.20],
    ['lunch', 10, 13, 0.42],
    ['merienda', 14, 16, 0.13],
    ['dinner', 17, 20, 0.25],
  ]
  const UTANG_NAMES = ['Kuya Jun (tricycle)', 'Ate Weng (sari-sari)', 'Sir Mike (office)', 'Mang Tonyo', 'Ma\'am Joy']
  const sales: {
    id: string; venueId: string; userId: string | null; soldAt: Date; channel: Channel; total: number
    note: string | null; customerName: string | null; isPaid: boolean
  }[] = []
  const saleItems: { id: string; saleId: string; dishId: string; qty: number; unitPrice: number; unitCost: number }[] = []

  const addLine = (lines: Map<string, number>, key: string, qty: number) =>
    lines.set(key, (lines.get(key) ?? 0) + qty)

  for (let i = 0; i < days; i++) {
    const date = addDays(firstDay, i)
    const dow = dayOfWeek(date)
    const dom = Number(date.slice(8, 10))
    // Near offices: weekdays are busiest, Sunday is slow; paydays bump traffic.
    let orders = dow === 0 ? 26 : dow === 6 ? 36 : 46
    if (dom === 15 || dom === 30 || dom === 31 || dom === 1) orders = Math.round(orders * 1.2)
    orders += rng.int(-4, 4)

    for (const [slot, h0, h1, share] of SLOT_HOURS) {
      const n = Math.max(1, Math.round(orders * share))
      const menu: [string, number][] = DISHES
        .filter(d => (d.isActive ?? true) && (d.pop[slot] ?? 0) > 0)
        .map(d => [d.key, d.pop[slot]!])
      for (let k = 0; k < n; k++) {
        const soldAt = manilaInstant(date, rng.int(h0, h1), rng.int(0, 59))
        if (soldAt.getTime() > now.getTime()) continue

        const channel = rng.weighted<Channel>([['dine_in', 55], ['takeout', 30], ['delivery', 12], ['other', 3]])
        const lines = new Map<string, number>()
        const mains = channel === 'dine_in' ? rng.weighted([[1, 55], [2, 30], [3, 15]]) : rng.weighted([[1, 40], [2, 35], [3, 18], [4, 7]])
        for (let m = 0; m < mains; m++) addLine(lines, rng.weighted(menu), 1)

        // Ulam comes with rice ordered separately; silog already has rice.
        const ulamCount = [...lines].filter(([key]) => dishInfo.get(key)!.def.category === 'Ulam').reduce((s, [, q]) => s + q, 0)
        if (ulamCount > 0) addLine(lines, rng.chance(0.2) ? 'garlicrice' : 'rice', ulamCount + (rng.chance(0.3) ? 1 : 0))
        if (rng.chance(slot === 'merienda' ? 0.15 : 0.35)) addLine(lines, rng.weighted([['softdrink', 6], ['water', 3], ['sago', 4]]), rng.chance(0.25) ? 2 : 1)

        const id = uuid()
        let total = 0
        for (const [key, qty] of lines) {
          const info = dishInfo.get(key)!
          total += info.price * qty
          saleItems.push({ id: uuid(), saleId: id, dishId: info.id, qty, unitPrice: info.price, unitCost: info.cost })
        }

        // A few regulars run a tab (utang); only recent ones are still unpaid.
        const daysAgo = days - 1 - i
        const isUtang = channel === 'dine_in' && rng.chance(0.025)
        sales.push({
          id, venueId, userId, soldAt, channel, total,
          note: channel === 'delivery' ? rng.pick(['Grab order', 'foodpanda order', 'Messenger order']) : null,
          customerName: isUtang ? rng.pick(UTANG_NAMES) : null,
          isPaid: !(isUtang && daysAgo <= 6),
        })
      }
    }
  }
  sales.sort((a, b) => a.soldAt.getTime() - b.soldAt.getTime())

  // Staff and shifts
  const employeeId = new Map<string, string>()
  const employees = EMPLOYEES.map(e => {
    const id = uuid(); employeeId.set(e.key, id)
    return {
      id, venueId, fullName: e.fullName, role: e.role, payType: e.payType, payRate: cents(e.payPeso),
      startDate: addDays(today, -e.startDaysAgo), isActive: true, contactNumber: e.phone,
    }
  })
  const shifts: {
    id: string; venueId: string; employeeId: string; shiftDate: string; shiftType: ShiftTypeKey; status: ShiftStatusKey
    timeIn: string | null; timeOut: string | null; hoursWorked: string; otHours: string; lateHours: string
    grossPay: number; note: string | null; createdBy: string | null
  }[] = []
  for (let i = 0; i < days; i++) {
    const date = addDays(firstDay, i)
    if (date > today) break
    const dow = dayOfWeek(date)
    for (const e of EMPLOYEES) {
      if (dow === e.offDay || date < addDays(today, -e.startDaysAgo)) continue
      const preset = SHIFT_TYPES[e.shift]
      const status: ShiftStatusKey = rng.weighted([['present', 88], ['late', 8], ['absent', 3], ['leave', 1]])
      const late = status === 'late' ? rng.pick([0.25, 0.5, 1]) : 0
      const ot = status === 'present' && rng.chance(0.1) ? 1 : 0
      const worked = status === 'absent' || status === 'leave' ? 0 : preset.hours
      const hourly = hourlyRateCents(e.payType, cents(e.payPeso))
      shifts.push({
        id: uuid(), venueId, employeeId: employeeId.get(e.key)!, shiftDate: date, shiftType: e.shift, status,
        timeIn: worked ? preset.timeIn : null, timeOut: worked ? preset.timeOut : null,
        hoursWorked: qtyStr(worked), otHours: qtyStr(ot), lateHours: qtyStr(late),
        grossPay: computeGrossPayCents(status, worked, ot, late, hourly),
        note: status === 'leave' ? 'Family errand' : status === 'absent' ? 'Sick, texted in the morning' : null,
        createdBy: userId,
      })
    }
  }

  // Payroll: one run for the most recent finished half-month.
  const payrollRuns: { id: string; venueId: string; periodStart: string; periodEnd: string; totalGross: number; totalDeductions: number; totalNet: number; note: string }[] = []
  const payrollItems: { id: string; payrollRunId: string; employeeId: string; daysWorked: string; grossPay: number; deductions: number; netPay: number; note: string | null }[] = []
  const dom = Number(today.slice(8, 10))
  const monthStart = today.slice(0, 8) + '01'
  const [periodStart, periodEnd] = dom > 15
    ? [monthStart, today.slice(0, 8) + '15']
    : [addDays(monthStart, -1).slice(0, 8) + '16', addDays(monthStart, -1)]
  if (periodStart >= firstDay) {
    const runId = uuid()
    let gross = 0, deductions = 0
    for (const e of EMPLOYEES) {
      const mine = shifts.filter(s => s.employeeId === employeeId.get(e.key) && s.shiftDate >= periodStart && s.shiftDate <= periodEnd)
      const worked = mine.filter(s => s.status === 'present' || s.status === 'late').length
      const g = e.payType === 'monthly' ? Math.round(cents(e.payPeso) / 2) : mine.reduce((s, x) => s + x.grossPay, 0)
      // SSS, PhilHealth and Pag-IBIG employee shares, roughly 7% combined.
      const d = Math.round(g * 0.07)
      gross += g; deductions += d
      payrollItems.push({ id: uuid(), payrollRunId: runId, employeeId: employeeId.get(e.key)!, daysWorked: qtyStr(worked), grossPay: g, deductions: d, netPay: g - d, note: null })
    }
    payrollRuns.push({ id: runId, venueId, periodStart, periodEnd, totalGross: gross, totalDeductions: deductions, totalNet: gross - deductions, note: `Semi-monthly payroll (${SAMPLE_NOTE})` })
  }

  // Expenses
  const expenses: { id: string; venueId: string; userId: string | null; expensedAt: string; category: ExpenseCategory; amount: number; vendor: string; note: string; isRecurring: boolean; recurrenceDay: number | null }[] = []
  const addExpense = (expensedAt: string, category: ExpenseCategory, peso: number, vendor: string, note: string, recurrenceDay: number | null = null) =>
    expenses.push({ id: uuid(), venueId, userId, expensedAt, category, amount: cents(peso), vendor, note: `${note} (${SAMPLE_NOTE})`, isRecurring: recurrenceDay !== null, recurrenceDay })

  for (let i = 0; i < days; i++) {
    const date = addDays(firstDay, i)
    const d = Number(date.slice(8, 10))
    const dow = dayOfWeek(date)
    if (d === 1) addExpense(date, 'rent', 25000, 'Landlord (Mrs. Santos)', 'Monthly rent', 1)
    if (d === 5) addExpense(date, 'utilities', 1699, 'Internet provider', 'Fiber internet', 5)
    if (d === 10) addExpense(date, 'utilities', rng.int(7800, 9200), 'Electric company', 'Electricity bill', 10)
    if (d === 12) addExpense(date, 'utilities', rng.int(1400, 1800), 'Water district', 'Water bill', 12)
    if (i % 5 === 2) addExpense(date, 'utilities', 1150, 'LPG dealer', 'LPG refill, 11 kg tank')
    if (i % 2 === 0) addExpense(date, 'ingredients', rng.int(2800, 4000), "Mang Ben's Meat Stall", 'Pork, chicken and beef')
    if (dow !== 0) addExpense(date, 'ingredients', rng.int(600, 1000), 'Aling Cora Gulayan', 'Vegetables and calamansi')
    if (dow === 2 || dow === 4 || dow === 6) addExpense(date, 'ingredients', rng.int(600, 900), 'Bangus ni Kuya Dodong', 'Bangus')
    if (dow === 1) addExpense(date, 'ingredients', rng.int(4000, 5500), 'Sari-Mart Wholesale', 'Rice, oil, sauces and noodles')
    if (dow === 3) addExpense(date, 'ingredients', rng.int(1600, 2200), 'Barangay Drinks Depot', 'Soft drinks and water')
    if (dow === 5) addExpense(date, 'marketing', 500, 'Facebook', 'Page boost for the weekend menu')
    if (i === 3) addExpense(date, 'marketing', 650, 'Print shop', 'Tarpaulin menu board')
    if (i % 10 === 6) addExpense(date, 'other', rng.int(350, 550), 'Sari-Mart Wholesale', 'Dishwashing liquid and trash bags')
    if (i % 14 === 9) addExpense(date, 'other', 1200, 'Sari-Mart Wholesale', 'Takeout containers (200 pcs)')
  }
  // Payroll is paid on the 15th and the last day of the month. The run above
  // gives the exact amount for its period; other paydays use a close estimate.
  const halfMonthNet = Math.round(EMPLOYEES.reduce((s, e) =>
    s + (e.payType === 'monthly' ? cents(e.payPeso) / 2 : cents(e.payPeso) * 13), 0) * 0.93)
  for (let i = 0; i < days; i++) {
    const date = addDays(firstDay, i)
    const isPayday = date.slice(8, 10) === '15' || addDays(date, 1).slice(8, 10) === '01'
    if (!isPayday || date > today) continue
    const run = payrollRuns.find(r => r.periodEnd === date)
    addExpense(date, 'labor', (run ? run.totalNet : halfMonthNet) / 100, 'Staff payroll', 'Semi-monthly payroll')
  }

  // Waste
  const wasteDefs: [number, string, number, WasteReason, string][] = [
    [2, 'kangkong', 4, 'spoilage', 'Wilted before lunch'],
    [5, 'liempo', 0.4, 'overcooked', 'Lechon kawali burned in the fryer'],
    [9, 'egg', 6, 'dropped', 'Tray fell during delivery'],
    [13, 'gulaman', 3, 'expired', 'Past the date on the pack'],
    [18, 'rice', 1.2, 'other', 'Leftover rice at closing'],
    [24, 'tomato', 0.5, 'spoilage', 'Soft and bruised'],
  ]
  const wasteLogs = wasteDefs
    .filter(([daysAgo]) => daysAgo < days)
    .map(([daysAgo, key, qty, reason, note]) => {
      const ing = ingredientById.get(key)!
      return {
        id: uuid(), venueId, userId, ingredientId: ing.id, ingredientName: ing.def.name, qty: qtyStr(qty), unit: ing.def.unit,
        reason, estimatedCost: Math.round(qty * ing.costPerUnit), note, wastedAt: addDays(today, -daysAgo),
      }
    })

  // Checklists with a week of completed runs (today's opening is done, closing not yet)
  const checklistTemplates: { id: string; venueId: string; kind: 'opening' | 'closing'; name: string }[] = []
  const checklistItems: { id: string; templateId: string; position: number; label: string }[] = []
  const checklistRuns: { id: string; venueId: string; templateId: string; kind: 'opening' | 'closing'; runDate: string; startedAt: Date; completedAt: Date | null; completedBy: string | null; note: string | null }[] = []
  const checklistRunItems: { id: string; runId: string; position: number; label: string; checked: boolean; checkedAt: Date | null; checkedBy: string | null }[] = []
  for (const [kind, labels, hour] of [['opening', OPENING_CHECKLIST, 6], ['closing', CLOSING_CHECKLIST, 21]] as const) {
    const templateId = uuid()
    checklistTemplates.push({ id: templateId, venueId, kind, name: kind === 'opening' ? 'Opening checklist' : 'Closing checklist' })
    labels.forEach((label, position) => checklistItems.push({ id: uuid(), templateId, position, label }))
    for (let back = Math.min(6, days - 1); back >= 0; back--) {
      const runDate = addDays(today, -back)
      const startedAt = manilaInstant(runDate, hour, 5)
      if (startedAt.getTime() > now.getTime()) continue
      const runId = uuid()
      const skipped = back === 3 && kind === 'closing' ? 4 : -1 // one closing run left unfinished
      const completedAt = skipped >= 0 ? null : manilaInstant(runDate, hour, 35)
      checklistRuns.push({ id: runId, venueId, templateId, kind, runDate, startedAt, completedAt, completedBy: completedAt ? userId : null, note: skipped >= 0 ? 'Left early, power outage' : null })
      labels.forEach((label, position) => {
        const checked = skipped < 0 || position < skipped
        checklistRunItems.push({ id: uuid(), runId, position, label, checked, checkedAt: checked ? manilaInstant(runDate, hour, 6 + position * 5) : null, checkedBy: checked ? userId : null })
      })
    }
  }

  // A few dine-in tables include a senior citizen or PWD, with the 20%
  // discount on their share. Its own random stream, so the sales above keep
  // their items; only these tables' totals come down. The sample venue is
  // not VAT-registered, so no VAT comes off first.
  const discRng = makeRng((opts.seed ?? 20261213) + 11)
  const saleAdjustments: {
    saleId: string; venueId: string; kind: 'senior' | 'pwd'; subtotal: number; regularDiscount: number
    vatRemoved: number; statutoryDiscount: number; vatExemptSales: number; serviceCharge: number
    qualified: number; diners: number; holderName: string; holderIdNumber: string; createdAt: Date
  }[] = []
  for (const s of sales) {
    if (s.channel !== 'dine_in' || !s.isPaid || s.customerName || !discRng.chance(0.04)) continue
    const kind = discRng.chance(0.75) ? 'senior' as const : 'pwd' as const
    const diners = discRng.weighted<number>([[1, 30], [2, 45], [3, 25]])
    const bill = computeBill({ subtotal: s.total, vatRegistered: false, discount: { kind, qualified: 1, diners } })
    if ('error' in bill) continue
    const [holderName, holderIdNumber] = discRng.pick(kind === 'senior' ? SENIOR_HOLDERS : PWD_HOLDERS)
    s.total = bill.total
    saleAdjustments.push({
      saleId: s.id, venueId, kind, subtotal: bill.subtotal, regularDiscount: 0, vatRemoved: bill.vatRemoved,
      statutoryDiscount: bill.statutoryDiscount, vatExemptSales: bill.vatExemptSales, serviceCharge: 0,
      qualified: 1, diners, holderName, holderIdNumber, createdAt: s.soldAt,
    })
  }

  // How each paid sale was paid, and a week of end-of-day drawer counts.
  // A separate random stream, so adding these doesn't change any sale above.
  const payRng = makeRng((opts.seed ?? 20261213) + 7)
  const salePayments: { id: string; venueId: string; saleId: string; method: PaymentMethod; amount: number; paidAt: Date; userId: string | null }[] = []
  for (const s of sales) {
    if (!s.isPaid) continue
    const method: PaymentMethod = s.channel === 'delivery'
      ? (s.note === 'Messenger order' ? 'gcash' : 'other')
      : payRng.weighted<PaymentMethod>([['cash', 62], ['gcash', 28], ['maya', 6], ['card', 4]])
    // A settled tab is paid a day or two after it was rung up.
    let paidAt = s.soldAt
    if (s.customerName) {
      const later = new Date(s.soldAt.getTime() + payRng.int(1, 2) * 86_400_000)
      paidAt = later.getTime() < now.getTime() ? later : now
    }
    salePayments.push({ id: uuid(), venueId, saleId: s.id, method, amount: s.total, paidAt, userId: s.userId })
  }

  const OPENING_FLOAT = cents(1500)
  const dayCloses: {
    id: string; venueId: string; businessDate: string; openingFloat: number; cashOut: number; cashSales: number
    expectedCash: number; countedCash: number; difference: number; paymentTotals: Record<PaymentMethod, number>
    note: string | null; closedBy: string | null; closedAt: Date
  }[] = []
  for (let back = Math.min(6, days - 1); back >= 1; back--) {
    const date = addDays(today, -back)
    const totals = Object.fromEntries(PAYMENT_METHODS.map(m => [m, 0])) as Record<PaymentMethod, number>
    for (const p of salePayments) if (manilaDate(p.paidAt) === date) totals[p.method] += p.amount
    const cashOut = cents(payRng.pick([0, 0, 150, 280, 420]))
    const expected = OPENING_FLOAT + totals.cash - cashOut
    // Most nights balance; now and then the drawer is a little over or short.
    const diff = payRng.weighted<number>([[0, 70], [-cents(20), 10], [cents(10), 8], [-cents(75), 7], [cents(50), 5]])
    dayCloses.push({
      id: uuid(), venueId, businessDate: date, openingFloat: OPENING_FLOAT, cashOut, cashSales: totals.cash,
      expectedCash: expected, countedCash: expected + diff, difference: diff, paymentTotals: totals,
      note: diff < -cents(50) ? 'Short; may be wrong change on a ₱1,000 bill' : null,
      closedBy: userId, closedAt: manilaInstant(date, 21, 10),
    })
  }

  // Every sale gets the next receipt number, in the order it was rung up, the
  // way the till hands them out. No BIR permit number in the sample profile,
  // so its receipts say they aren't official sales invoices.
  const receiptOrder = [...sales].sort((a, b) => a.soldAt.getTime() - b.soldAt.getTime())
  const saleReceipts = receiptOrder.map((s, i) => ({
    id: uuid(), venueId, saleId: s.id, number: i + 1, issuedAt: s.soldAt,
    voidedAt: null as Date | null, voidedTotal: null as number | null, voidedBy: null as string | null,
  }))
  const receiptCounter = { venueId, lastNumber: saleReceipts.length, updatedAt: now }
  const businessProfile = {
    venueId,
    registeredName: 'Kusina ni Aling Nena',
    tin: '000-000-000-00000',
    address: '12 Mabini St., Brgy. San Roque, Quezon City',
    ptuNumber: null as string | null,
    receiptFooter: 'Salamat po! Balik kayo.',
    updatedAt: now,
  }

  return {
    venueSettings: {
      monthlyRevenueGoal: cents(350000),
      monthlyExpenseBudget: cents(260000),
      foodCostTarget: 35,
    },
    suppliers, ingredients, dishes, recipeItems, sales, saleItems, salePayments, dayCloses,
    saleReceipts, receiptCounter, businessProfile, saleAdjustments,
    employees, shifts, payrollRuns, payrollItems, expenses, wasteLogs,
    checklistTemplates, checklistItems, checklistRuns, checklistRunItems,
  }
}

export type DemoBusiness = ReturnType<typeof buildDemoBusiness>
