import {
  pgTable, pgEnum, uuid, text, integer, numeric,
  boolean, timestamp, date, jsonb, index, unique, check,
} from 'drizzle-orm/pg-core'
import { relations, sql } from 'drizzle-orm'

// ── Enums ─────────────────────────────────────────────────────────────────────

export const userRoleEnum = pgEnum('user_role', ['owner', 'staff'])
export const saleChannelEnum = pgEnum('sale_channel', ['dine_in', 'takeout', 'delivery', 'other'])
export const expenseCategoryEnum = pgEnum('expense_category', [
  'ingredients', 'labor', 'rent', 'utilities', 'marketing', 'other',
])
export const wasteReasonEnum = pgEnum('waste_reason', ['spoilage', 'overcooked', 'dropped', 'expired', 'other'])
export const payTypeEnum = pgEnum('pay_type', ['daily', 'monthly', 'hourly'])
export const shiftTypeEnum   = pgEnum('shift_type',   ['opening', 'mid', 'closing', 'full', 'custom'])
export const shiftStatusEnum = pgEnum('shift_status', ['present', 'late', 'absent', 'leave'])
export const kitchenStatusEnum  = pgEnum('kitchen_status', ['new', 'preparing', 'ready', 'served'])
export const checklistKindEnum  = pgEnum('checklist_kind', ['opening', 'closing'])

// ── Accounts ──────────────────────────────────────────────────────────────────

export const planEnum = pgEnum('plan', ['free', 'pro', 'premium'])

export const accounts = pgTable('accounts', {
  id:              uuid('id').primaryKey().defaultRandom(),
  plan:            planEnum('plan').notNull().default('free'),
  planExpiresAt:   timestamp('plan_expires_at', { withTimezone: true }),
  trialStartedAt:  timestamp('trial_started_at', { withTimezone: true }),
  // Daily AI token budget tracking (Premium-only feature).
  // aiTokensDate is the venue-local date the counter refers to; when a request
  // arrives on a new day we reset aiTokensToday to 0 before adding.
  aiTokensToday:   integer('ai_tokens_today').notNull().default(0),
  aiTokensDate:    date('ai_tokens_date'),
  // Cached "AI push" insight text generated once per day (Premium).
  aiPushText:      text('ai_push_text'),
  aiPushDate:      date('ai_push_date'),
  createdAt:       timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── Users (mirrors Supabase auth.users) ──────────────────────────────────────

export const users = pgTable('users', {
  id:            uuid('id').primaryKey(), // = Supabase auth.users.id
  accountId:     uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  role:          userRoleEnum('role').notNull().default('owner'),
  fullName:      text('full_name'),
  email:         text('email'),
  contactNumber: text('contact_number'),
  createdAt:     timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('users_account_idx').on(t.accountId), index('users_email_idx').on(t.email)])

// ── Staff invites ────────────────────────────────────────────────────────────
// An owner invites a teammate by email. When someone signs up with that email
// (confirmed by Supabase), onboarding offers to join this account as staff
// instead of creating a new business. Created in supabase/migrations-manual/0014.

export const staffInvites = pgTable('staff_invites', {
  id:         uuid('id').primaryKey().defaultRandom(),
  accountId:  uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  email:      text('email').notNull(), // stored lowercase
  fullName:   text('full_name'),
  invitedBy:  uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt:  timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  revokedAt:  timestamp('revoked_at', { withTimezone: true }),
}, (t) => [index('staff_invites_account_idx').on(t.accountId), index('staff_invites_email_idx').on(t.email)])

// ── Venues (1 per account in v1; schema is multi-venue ready) ────────────────

export const venues = pgTable('venues', {
  id:                    uuid('id').primaryKey().defaultRandom(),
  accountId:             uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  name:                  text('name').notNull(),
  timezone:              text('timezone').notNull().default('Asia/Manila'),
  currency:              text('currency').notNull().default('PHP'),
  monthlyRevenueGoal:    integer('monthly_revenue_goal').notNull().default(0),   // cents
  monthlyExpenseBudget:  integer('monthly_expense_budget').notNull().default(0), // cents
  vatRegistered:         boolean('vat_registered').notNull().default(false),
  dailyRevenueTarget:    integer('daily_revenue_target').notNull().default(0),   // cents; 0 = derive from monthly
  foodCostTarget:        integer('food_cost_target').notNull().default(35),      // %; "good" threshold
  menuTheme:             text('menu_theme').notNull().default('ember'),           // theme applied to /m/[venueId] public menu
  // Online ordering on the public QR menu — opt-in per venue. Customers order
  // and pay to the owner's own GCash (no processor cut), like the in-app POS.
  onlineOrderingEnabled: boolean('online_ordering_enabled').notNull().default(false),
  gcashNumber:           text('gcash_number'),   // owner's GCash mobile number shown at checkout
  gcashName:             text('gcash_name'),      // GCash account name shown so customers send to the right person
  createdAt:             timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt:             timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('venues_account_idx').on(t.accountId)])

// ── Suppliers ─────────────────────────────────────────────────────────────────

export const suppliers = pgTable('suppliers', {
  id:          uuid('id').primaryKey().defaultRandom(),
  venueId:     uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  name:        text('name').notNull(),
  contactName: text('contact_name'),
  phone:       text('phone'),
  email:       text('email'),
  notes:       text('notes'),
  createdAt:   timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt:   timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('suppliers_venue_idx').on(t.venueId)])

// ── Ingredients ───────────────────────────────────────────────────────────────

export const ingredients = pgTable('ingredients', {
  id:                uuid('id').primaryKey().defaultRandom(),
  venueId:           uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  supplierId:        uuid('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  name:              text('name').notNull(),
  unit:              text('unit').notNull(), // kg, g, L, mL, pcs …
  costPerUnit:       integer('cost_per_unit').notNull().default(0), // cents
  stockQty:          numeric('stock_qty', { precision: 12, scale: 4 }).notNull().default('0'),
  lowStockThreshold: numeric('low_stock_threshold', { precision: 12, scale: 4 }).notNull().default('0'),
  createdAt:         timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt:         timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('ingredients_venue_idx').on(t.venueId),
  index('ingredients_supplier_idx').on(t.supplierId),
])

// ── Dishes ────────────────────────────────────────────────────────────────────

export const dishes = pgTable('dishes', {
  id:           uuid('id').primaryKey().defaultRandom(),
  venueId:      uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  name:         text('name').notNull(),
  description:  text('description'),                  // shown on the public QR menu; optional
  category:     text('category').notNull().default('Other'),
  price:        integer('price').notNull().default(0), // cents
  isActive:     boolean('is_active').notNull().default(true),
  soldOutDate:  date('sold_out_date'),                // null = available; today's date = 86'd
  createdAt:    timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt:    timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('dishes_venue_idx').on(t.venueId)])

// ── Recipe Items ──────────────────────────────────────────────────────────────

export const recipeItems = pgTable('recipe_items', {
  id:           uuid('id').primaryKey().defaultRandom(),
  dishId:       uuid('dish_id').notNull().references(() => dishes.id, { onDelete: 'cascade' }),
  ingredientId: uuid('ingredient_id').notNull().references(() => ingredients.id, { onDelete: 'restrict' }),
  qty:          numeric('qty', { precision: 12, scale: 4 }).notNull(),
}, (t) => [
  index('recipe_items_dish_idx').on(t.dishId),
  index('recipe_items_ingredient_idx').on(t.ingredientId),
])

// ── Sales ─────────────────────────────────────────────────────────────────────

export const sales = pgTable('sales', {
  id:       uuid('id').primaryKey().defaultRandom(),
  venueId:  uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  userId:   uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  soldAt:   timestamp('sold_at', { withTimezone: true }).notNull().defaultNow(),
  channel:  saleChannelEnum('channel').notNull().default('dine_in'),
  total:        integer('total').notNull().default(0), // cents
  note:         text('note'),
  customerName: text('customer_name'),                  // shown on receipts so staff can call out the customer
  customerPhone: text('customer_phone'),                // online orders capture a contact number
  paymentRef:   text('payment_ref'),                    // GCash reference the customer enters at online checkout
  isOnline:     boolean('is_online').notNull().default(false), // true = self-service order from the public QR menu
  isPaid:       boolean('is_paid').notNull().default(true), // false = open tab / utang / pending GCash
  // Kitchen Display System fields. Default 'served' so manual/historical sales
  // don't appear on /kds; POS marks new orders 'new' when sendToKitchen=true.
  kitchenStatus:    kitchenStatusEnum('kitchen_status').notNull().default('served'),
  kitchenStartedAt: timestamp('kitchen_started_at', { withTimezone: true }),
  kitchenReadyAt:   timestamp('kitchen_ready_at',   { withTimezone: true }),
  kitchenServedAt:  timestamp('kitchen_served_at',  { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('sales_venue_idx').on(t.venueId),
  index('sales_sold_at_idx').on(t.soldAt),
  index('sales_venue_date_idx').on(t.venueId, t.soldAt),
  // Partial index — open tabs / utang / pending GCash are the minority of rows.
  index('sales_venue_unpaid_idx').on(t.venueId).where(sql`${t.isPaid} = false`),
  // Partial index for KDS — active kitchen orders are a tiny minority.
  index('sales_venue_kitchen_active_idx').on(t.venueId)
    .where(sql`${t.kitchenStatus} <> 'served'`),
])

// ── Sale Items ────────────────────────────────────────────────────────────────

export const saleItems = pgTable('sale_items', {
  id:         uuid('id').primaryKey().defaultRandom(),
  saleId:     uuid('sale_id').notNull().references(() => sales.id, { onDelete: 'cascade' }),
  dishId:     uuid('dish_id').references(() => dishes.id, { onDelete: 'set null' }),
  qty:        integer('qty').notNull(),
  unitPrice:  integer('unit_price').notNull(), // cents, snapshot at sale time
  unitCost:   integer('unit_cost').notNull(),  // cents, snapshot at sale time
}, (t) => [index('sale_items_sale_idx').on(t.saleId)])

// ── Sale Payments ─────────────────────────────────────────────────────────────
// How a sale was paid. A sale paid in full at the counter gets one row; an
// open tab gets its row when it is settled, dated then, so the day's cash
// drawer counts what came in that day. Kept in its own table so a sale can be
// split across methods later, and so older sales simply have none.

export const PAYMENT_METHODS = ['cash', 'gcash', 'maya', 'card', 'other'] as const
export type PaymentMethod = typeof PAYMENT_METHODS[number]

export const salePayments = pgTable('sale_payments', {
  id:        uuid('id').primaryKey().defaultRandom(),
  venueId:   uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  saleId:    uuid('sale_id').notNull().references(() => sales.id, { onDelete: 'cascade' }),
  method:    text('method', { enum: PAYMENT_METHODS }).notNull(),
  amount:    integer('amount').notNull(), // cents
  paidAt:    timestamp('paid_at', { withTimezone: true }).notNull().defaultNow(),
  userId:    uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('sale_payments_sale_idx').on(t.saleId),
  index('sale_payments_venue_paid_idx').on(t.venueId, t.paidAt),
])

// ── Day Closes ────────────────────────────────────────────────────────────────
// One per venue per business day: the cash drawer count against what the
// day's cash payments say should be there, plus the day's totals by method.

export const dayCloses = pgTable('day_closes', {
  id:            uuid('id').primaryKey().defaultRandom(),
  venueId:       uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  businessDate:  date('business_date').notNull(),
  openingFloat:  integer('opening_float').notNull().default(0), // cents
  cashOut:       integer('cash_out').notNull().default(0),      // cents paid out of the drawer
  cashSales:     integer('cash_sales').notNull().default(0),    // cents
  expectedCash:  integer('expected_cash').notNull().default(0), // cents
  countedCash:   integer('counted_cash').notNull(),             // cents
  difference:    integer('difference').notNull(),               // counted - expected, cents
  paymentTotals: jsonb('payment_totals').$type<Record<string, number>>().notNull().default({}),
  note:          text('note'),
  closedBy:      uuid('closed_by').references(() => users.id, { onDelete: 'set null' }),
  closedAt:      timestamp('closed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique('day_closes_venue_date_unique').on(t.venueId, t.businessDate),
])

// ── Receipts ──────────────────────────────────────────────────────────────────
// Every sale gets the next receipt number for its venue, in order and with no
// gaps: the counter row is bumped inside the sale's own transaction, so a sale
// that fails to save takes its number back with it. Deleting a sale voids its
// receipt rather than freeing the number.

export const receiptCounters = pgTable('receipt_counters', {
  venueId:    uuid('venue_id').primaryKey().references(() => venues.id, { onDelete: 'cascade' }),
  lastNumber: integer('last_number').notNull().default(0),
  updatedAt:  timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const saleReceipts = pgTable('sale_receipts', {
  id:          uuid('id').primaryKey().defaultRandom(),
  venueId:     uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  saleId:      uuid('sale_id').references(() => sales.id, { onDelete: 'set null' }),
  number:      integer('number').notNull(),
  issuedAt:    timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  voidedAt:    timestamp('voided_at', { withTimezone: true }),
  voidedTotal: integer('voided_total'), // cents; the sale's total when it was voided
  voidedBy:    uuid('voided_by').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [
  unique('sale_receipts_venue_number_unique').on(t.venueId, t.number),
  unique('sale_receipts_sale_unique').on(t.saleId),
  index('sale_receipts_venue_issued_idx').on(t.venueId, t.issuedAt),
])

// How a sale's total was reached: its discount (plain, senior citizen or PWD)
// and service charge. Senior and PWD sales keep the holder's name and ID
// number, which the BIR asks the business to record. One row per sale.
export const saleAdjustments = pgTable('sale_adjustments', {
  saleId:            uuid('sale_id').primaryKey().references(() => sales.id, { onDelete: 'cascade' }),
  venueId:           uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  kind:              text('kind').notNull(),              // 'regular' | 'senior' | 'pwd' | 'none'
  subtotal:          integer('subtotal').notNull(),       // cents, items before anything
  regularDiscount:   integer('regular_discount').notNull().default(0),
  vatRemoved:        integer('vat_removed').notNull().default(0),
  statutoryDiscount: integer('statutory_discount').notNull().default(0),
  vatExemptSales:    integer('vat_exempt_sales').notNull().default(0),
  serviceCharge:     integer('service_charge').notNull().default(0),
  qualified:         integer('qualified').notNull().default(0),
  diners:            integer('diners').notNull().default(0),
  holderName:        text('holder_name'),
  holderIdNumber:    text('holder_id_number'),
  createdAt:         timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('sale_adjustments_venue_idx').on(t.venueId),
  check('sale_adjustments_kind_check', sql`${t.kind} in ('none', 'regular', 'senior', 'pwd')`),
])

// What the owner wants printed at the top of receipts and the Z-reading.
export const businessProfiles = pgTable('business_profiles', {
  venueId:        uuid('venue_id').primaryKey().references(() => venues.id, { onDelete: 'cascade' }),
  registeredName: text('registered_name'),
  tin:            text('tin'),
  address:        text('address'),
  ptuNumber:      text('ptu_number'),   // BIR Permit to Use, if the owner has one for this system
  receiptFooter:  text('receipt_footer'),
  updatedAt:      timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ── Expenses ──────────────────────────────────────────────────────────────────

export const expenses = pgTable('expenses', {
  id:            uuid('id').primaryKey().defaultRandom(),
  venueId:       uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  userId:        uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  expensedAt:    date('expensed_at').notNull(),
  category:      expenseCategoryEnum('category').notNull().default('other'),
  amount:        integer('amount').notNull(), // cents
  vendor:        text('vendor'),
  note:          text('note'),
  isRecurring:   boolean('is_recurring').notNull().default(false),
  recurrenceDay: integer('recurrence_day'), // 1-28, day of month it recurs
  createdAt:     timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('expenses_venue_idx').on(t.venueId),
  index('expenses_date_idx').on(t.expensedAt),
  index('expenses_venue_date_idx').on(t.venueId, t.expensedAt),
])

// ── Audit Log ─────────────────────────────────────────────────────────────────

export const auditLogs = pgTable('audit_logs', {
  id:         uuid('id').primaryKey().defaultRandom(),
  venueId:    uuid('venue_id').references(() => venues.id, { onDelete: 'set null' }),
  userId:     uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  action:     text('action').notNull(), // e.g. 'sale.created', 'expense.deleted'
  tableName:  text('table_name').notNull(),
  recordId:   uuid('record_id').notNull(),
  oldData:    jsonb('old_data'),
  newData:    jsonb('new_data'),
  createdAt:  timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('audit_logs_venue_idx').on(t.venueId),
  index('audit_logs_created_at_idx').on(t.createdAt),
])

// ── Employees ─────────────────────────────────────────────────────────────────

export const employees = pgTable('employees', {
  id:            uuid('id').primaryKey().defaultRandom(),
  venueId:       uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  fullName:      text('full_name').notNull(),
  role:          text('role').notNull().default('Staff'),
  payType:       payTypeEnum('pay_type').notNull().default('daily'),
  payRate:       integer('pay_rate').notNull().default(0), // cents — per day (daily) or per month (monthly)
  startDate:     date('start_date').notNull(),
  isActive:      boolean('is_active').notNull().default(true),
  contactNumber: text('contact_number'),
  createdAt:     timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt:     timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('employees_venue_idx').on(t.venueId)])

// ── Payroll Runs ──────────────────────────────────────────────────────────────

export const payrollRuns = pgTable('payroll_runs', {
  id:              uuid('id').primaryKey().defaultRandom(),
  venueId:         uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  periodStart:     date('period_start').notNull(),
  periodEnd:       date('period_end').notNull(),
  totalGross:      integer('total_gross').notNull().default(0),      // cents
  totalDeductions: integer('total_deductions').notNull().default(0), // cents
  totalNet:        integer('total_net').notNull().default(0),        // cents
  note:            text('note'),
  createdAt:       timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('payroll_runs_venue_idx').on(t.venueId)])

// ── Payroll Items ─────────────────────────────────────────────────────────────

export const payrollItems = pgTable('payroll_items', {
  id:           uuid('id').primaryKey().defaultRandom(),
  payrollRunId: uuid('payroll_run_id').notNull().references(() => payrollRuns.id, { onDelete: 'cascade' }),
  employeeId:   uuid('employee_id').notNull().references(() => employees.id, { onDelete: 'restrict' }),
  daysWorked:   numeric('days_worked', { precision: 6, scale: 2 }).notNull().default('0'),
  grossPay:     integer('gross_pay').notNull().default(0),  // cents
  deductions:   integer('deductions').notNull().default(0), // cents
  netPay:       integer('net_pay').notNull().default(0),    // cents
  note:         text('note'),
}, (t) => [
  index('payroll_items_run_idx').on(t.payrollRunId),
  index('payroll_items_employee_idx').on(t.employeeId),
])

// ── Shifts ────────────────────────────────────────────────────────────────────
// Modeled on grayscale-coffee-club's barista shift system: one row per
// (employee, shift_date), with preset shift types + attendance status + a
// pay snapshot so future rate changes don't rewrite history.

export const shifts = pgTable('shifts', {
  id:           uuid('id').primaryKey().defaultRandom(),
  venueId:      uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  employeeId:   uuid('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  shiftDate:    date('shift_date').notNull(),
  shiftType:    shiftTypeEnum('shift_type').notNull().default('opening'),
  status:       shiftStatusEnum('status').notNull().default('present'),
  timeIn:       text('time_in'),                                    // 'HH:MM' venue-local
  timeOut:      text('time_out'),                                   // 'HH:MM' venue-local
  hoursWorked:  numeric('hours_worked', { precision: 5, scale: 2 }).notNull().default('0'),
  otHours:      numeric('ot_hours',     { precision: 5, scale: 2 }).notNull().default('0'),
  lateHours:    numeric('late_hours',   { precision: 5, scale: 2 }).notNull().default('0'),
  grossPay:     integer('gross_pay').notNull().default(0),         // cents; snapshot at save time
  note:         text('note'),
  createdBy:    uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt:    timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('shifts_venue_idx').on(t.venueId),
  index('shifts_employee_idx').on(t.employeeId),
  index('shifts_date_idx').on(t.shiftDate),
  index('shifts_venue_date_idx').on(t.venueId, t.shiftDate),
  unique('shifts_one_per_employee_per_day').on(t.employeeId, t.shiftDate),
])

// ── Waste Logs ────────────────────────────────────────────────────────────────

export const wasteLogs = pgTable('waste_logs', {
  id:             uuid('id').primaryKey().defaultRandom(),
  venueId:        uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  userId:         uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  ingredientId:   uuid('ingredient_id').references(() => ingredients.id, { onDelete: 'set null' }),
  ingredientName: text('ingredient_name').notNull(), // snapshot in case ingredient is later deleted
  qty:            numeric('qty', { precision: 12, scale: 4 }).notNull(),
  unit:           text('unit').notNull(),
  reason:         wasteReasonEnum('reason').notNull().default('other'),
  estimatedCost:  integer('estimated_cost').notNull().default(0), // cents
  note:           text('note'),
  wastedAt:       date('wasted_at').notNull(),
  createdAt:      timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('waste_logs_venue_idx').on(t.venueId),
  index('waste_logs_date_idx').on(t.wastedAt),
])

// ── Checklist Templates ───────────────────────────────────────────────────────
// Two templates per venue (opening + closing) editable in /checklists. A
// single template per (venue, kind) is the v1 contract — enforced by unique
// constraint. Item labels live on `checklist_items`.

export const checklistTemplates = pgTable('checklist_templates', {
  id:         uuid('id').primaryKey().defaultRandom(),
  venueId:    uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  kind:       checklistKindEnum('kind').notNull(),
  name:       text('name').notNull(), // e.g. "Opening checklist"
  createdAt:  timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt:  timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('checklist_templates_venue_idx').on(t.venueId),
  unique('checklist_templates_one_per_kind').on(t.venueId, t.kind),
])

export const checklistItems = pgTable('checklist_items', {
  id:         uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id').notNull().references(() => checklistTemplates.id, { onDelete: 'cascade' }),
  position:   integer('position').notNull().default(0),
  label:      text('label').notNull(),
  createdAt:  timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('checklist_items_template_idx').on(t.templateId),
])

// One run per (venue, kind, runDate) — uniqueness enforced.
export const checklistRuns = pgTable('checklist_runs', {
  id:           uuid('id').primaryKey().defaultRandom(),
  venueId:      uuid('venue_id').notNull().references(() => venues.id, { onDelete: 'cascade' }),
  templateId:   uuid('template_id').references(() => checklistTemplates.id, { onDelete: 'set null' }),
  kind:         checklistKindEnum('kind').notNull(),
  runDate:      date('run_date').notNull(),  // venue-local date
  startedAt:    timestamp('started_at',    { withTimezone: true }).notNull().defaultNow(),
  completedAt:  timestamp('completed_at',  { withTimezone: true }),
  completedBy:  uuid('completed_by').references(() => users.id, { onDelete: 'set null' }),
  note:         text('note'),
}, (t) => [
  index('checklist_runs_venue_idx').on(t.venueId),
  index('checklist_runs_date_idx').on(t.runDate),
  unique('checklist_runs_one_per_day').on(t.venueId, t.kind, t.runDate),
])

export const checklistRunItems = pgTable('checklist_run_items', {
  id:         uuid('id').primaryKey().defaultRandom(),
  runId:      uuid('run_id').notNull().references(() => checklistRuns.id, { onDelete: 'cascade' }),
  position:   integer('position').notNull().default(0),
  label:      text('label').notNull(),       // snapshot in case template item is later edited
  checked:    boolean('checked').notNull().default(false),
  checkedAt:  timestamp('checked_at', { withTimezone: true }),
  checkedBy:  uuid('checked_by').references(() => users.id, { onDelete: 'set null' }),
}, (t) => [
  index('checklist_run_items_run_idx').on(t.runId),
])

// ── Claude connector (MCP) ────────────────────────────────────────────────────
// An owner connects Claude to their business, read-only. Claude signs in
// through OAuth (claude.ai, Claude Desktop) or with a personal access token
// made in Settings (Claude Code). Only a hash of each token is kept; the token
// itself is shown once. Created in supabase/migrations-manual/0018.

// Apps that registered themselves to start an OAuth sign-in (RFC 7591).
export const mcpOauthClients = pgTable('mcp_oauth_clients', {
  clientId:     text('client_id').primaryKey(),
  clientName:   text('client_name'),
  redirectUris: jsonb('redirect_uris').$type<string[]>().notNull(),
  createdAt:    timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// One-time codes handed back after the owner presses Allow. Kept 10 minutes.
export const mcpOauthCodes = pgTable('mcp_oauth_codes', {
  codeHash:      text('code_hash').primaryKey(),
  clientId:      text('client_id').notNull().references(() => mcpOauthClients.clientId, { onDelete: 'cascade' }),
  accountId:     uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  userId:        uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  redirectUri:   text('redirect_uri').notNull(),
  codeChallenge: text('code_challenge').notNull(),
  expiresAt:     timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt:        timestamp('used_at', { withTimezone: true }),
  createdAt:     timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// A connection: a personal token, or an OAuth grant with its access and
// refresh tokens. Revoking the row cuts Claude off at once.
export const mcpTokens = pgTable('mcp_tokens', {
  id:                  uuid('id').primaryKey().defaultRandom(),
  accountId:           uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  userId:              uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind:                text('kind', { enum: ['personal', 'oauth'] }).notNull(),
  name:                text('name').notNull(),
  clientId:            text('client_id').references(() => mcpOauthClients.clientId, { onDelete: 'cascade' }),
  tokenHash:           text('token_hash').notNull(),
  tokenHint:           text('token_hint').notNull(),            // last 4 characters, to tell tokens apart
  expiresAt:           timestamp('expires_at', { withTimezone: true }),          // null = until revoked
  refreshHash:         text('refresh_hash'),
  previousRefreshHash: text('previous_refresh_hash'),            // a reused old refresh token revokes the grant
  refreshExpiresAt:    timestamp('refresh_expires_at', { withTimezone: true }),
  lastUsedAt:          timestamp('last_used_at', { withTimezone: true }),
  revokedAt:           timestamp('revoked_at', { withTimezone: true }),
  createdAt:           timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  unique('mcp_tokens_token_hash_unique').on(t.tokenHash),
  unique('mcp_tokens_refresh_hash_unique').on(t.refreshHash),
  index('mcp_tokens_account_idx').on(t.accountId),
  check('mcp_tokens_kind_check', sql`${t.kind} in ('personal', 'oauth')`),
])

// Every tool call Claude makes, for the owner's log and for rate limits.
export const mcpToolCalls = pgTable('mcp_tool_calls', {
  id:         uuid('id').primaryKey().defaultRandom(),
  tokenId:    uuid('token_id').references(() => mcpTokens.id, { onDelete: 'set null' }),
  accountId:  uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  venueId:    uuid('venue_id').references(() => venues.id, { onDelete: 'set null' }),
  tool:       text('tool').notNull(),
  ok:         boolean('ok').notNull(),
  error:      text('error'),
  durationMs: integer('duration_ms').notNull().default(0),
  createdAt:  timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('mcp_tool_calls_token_created_idx').on(t.tokenId, t.createdAt),
  index('mcp_tool_calls_account_created_idx').on(t.accountId, t.createdAt),
])

// ── Relations ─────────────────────────────────────────────────────────────────

export const accountsRelations = relations(accounts, ({ many }) => ({
  users:  many(users),
  venues: many(venues),
}))

export const usersRelations = relations(users, ({ one, many }) => ({
  account:   one(accounts, { fields: [users.accountId], references: [accounts.id] }),
  sales:     many(sales),
  expenses:  many(expenses),
  wasteLogs: many(wasteLogs),
}))

export const venuesRelations = relations(venues, ({ one, many }) => ({
  account:            one(accounts, { fields: [venues.accountId], references: [accounts.id] }),
  suppliers:          many(suppliers),
  ingredients:        many(ingredients),
  dishes:             many(dishes),
  sales:              many(sales),
  expenses:           many(expenses),
  employees:          many(employees),
  payrollRuns:        many(payrollRuns),
  wasteLogs:          many(wasteLogs),
  checklistTemplates: many(checklistTemplates),
  checklistRuns:      many(checklistRuns),
}))

export const suppliersRelations = relations(suppliers, ({ one, many }) => ({
  venue:       one(venues, { fields: [suppliers.venueId], references: [venues.id] }),
  ingredients: many(ingredients),
}))

export const ingredientsRelations = relations(ingredients, ({ one, many }) => ({
  venue:       one(venues, { fields: [ingredients.venueId], references: [venues.id] }),
  supplier:    one(suppliers, { fields: [ingredients.supplierId], references: [suppliers.id] }),
  recipeItems: many(recipeItems),
  wasteLogs:   many(wasteLogs),
}))

export const dishesRelations = relations(dishes, ({ one, many }) => ({
  venue:       one(venues, { fields: [dishes.venueId], references: [venues.id] }),
  recipeItems: many(recipeItems),
  saleItems:   many(saleItems),
}))

export const recipeItemsRelations = relations(recipeItems, ({ one }) => ({
  dish:       one(dishes, { fields: [recipeItems.dishId], references: [dishes.id] }),
  ingredient: one(ingredients, { fields: [recipeItems.ingredientId], references: [ingredients.id] }),
}))

export const salesRelations = relations(sales, ({ one, many }) => ({
  venue:     one(venues, { fields: [sales.venueId], references: [venues.id] }),
  user:      one(users, { fields: [sales.userId], references: [users.id] }),
  saleItems: many(saleItems),
}))

export const saleItemsRelations = relations(saleItems, ({ one }) => ({
  sale: one(sales, { fields: [saleItems.saleId], references: [sales.id] }),
  dish: one(dishes, { fields: [saleItems.dishId], references: [dishes.id] }),
}))

export const expensesRelations = relations(expenses, ({ one }) => ({
  venue: one(venues, { fields: [expenses.venueId], references: [venues.id] }),
  user:  one(users, { fields: [expenses.userId], references: [users.id] }),
}))

export const employeesRelations = relations(employees, ({ one, many }) => ({
  venue:        one(venues, { fields: [employees.venueId], references: [venues.id] }),
  payrollItems: many(payrollItems),
}))

export const payrollRunsRelations = relations(payrollRuns, ({ one, many }) => ({
  venue: one(venues, { fields: [payrollRuns.venueId], references: [venues.id] }),
  items: many(payrollItems),
}))

export const payrollItemsRelations = relations(payrollItems, ({ one }) => ({
  payrollRun: one(payrollRuns, { fields: [payrollItems.payrollRunId], references: [payrollRuns.id] }),
  employee:   one(employees, { fields: [payrollItems.employeeId], references: [employees.id] }),
}))

export const wasteLogsRelations = relations(wasteLogs, ({ one }) => ({
  venue:      one(venues, { fields: [wasteLogs.venueId], references: [venues.id] }),
  ingredient: one(ingredients, { fields: [wasteLogs.ingredientId], references: [ingredients.id] }),
  user:       one(users, { fields: [wasteLogs.userId], references: [users.id] }),
}))

export const checklistTemplatesRelations = relations(checklistTemplates, ({ one, many }) => ({
  venue: one(venues, { fields: [checklistTemplates.venueId], references: [venues.id] }),
  items: many(checklistItems),
  runs:  many(checklistRuns),
}))

export const checklistItemsRelations = relations(checklistItems, ({ one }) => ({
  template: one(checklistTemplates, { fields: [checklistItems.templateId], references: [checklistTemplates.id] }),
}))

export const checklistRunsRelations = relations(checklistRuns, ({ one, many }) => ({
  venue:    one(venues, { fields: [checklistRuns.venueId], references: [venues.id] }),
  template: one(checklistTemplates, { fields: [checklistRuns.templateId], references: [checklistTemplates.id] }),
  user:     one(users, { fields: [checklistRuns.completedBy], references: [users.id] }),
  items:    many(checklistRunItems),
}))

export const checklistRunItemsRelations = relations(checklistRunItems, ({ one }) => ({
  run:  one(checklistRuns, { fields: [checklistRunItems.runId], references: [checklistRuns.id] }),
  user: one(users, { fields: [checklistRunItems.checkedBy], references: [users.id] }),
}))
