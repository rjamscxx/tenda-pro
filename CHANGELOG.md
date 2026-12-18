# Changelog

All notable changes to Tenda Pro will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- New logo: a cart with a rising sales line cut into the basket, on a smooth-corner orange tile. One shared design now drives the app, the browser icon, the phone home-screen icon and the link preview image (which still showed the old Sizzle mark).

### Fixed
- Forgot password, sign in, sign up and set new password no longer show a bare "Failed to fetch" when the sign-in service can't be reached; they say what happened and to try again. Rate limits and expired links get plain messages too.
- The set-new-password page no longer spins forever on an expired, used or other-browser link. It shows why and offers a new link.

### Added
- Claude connector (owner only, Pro): connect Claude to Tenda Pro and ask about sales, payment methods, top dishes, food cost and profit, expenses, stock, Z-readings, drawer counts and open orders. Read only. Connect from Claude with the address in Settings → Claude connector, or make an access token there for Claude Code. Each connection can be disconnected in Settings, and the latest questions are listed there. See docs/claude-connector.md.
- The Claude connector needs `npm run db:apply-manual` once for its new tables (0018). Until then the rest of the app works as before.
- Signing in from a link (like the Claude connect page) now returns you to that page instead of the dashboard.
- Payment methods: the POS, the Sales form and "Mark paid" ask how each sale was paid (Cash, GCash, Maya, Card or Other). Confirmed online orders count as GCash. The receipt prints the method, each paid sale shows it in the Sales list, and "Settle all" asks which method to use.
- Money in by method: the dashboard, the Close of Day summary, Close Day and Reports show today's or the month's payments split by Cash, GCash, Maya and Card. Older sales from before this update show as "Not recorded".
- Cash drawer count on Close Day: enter the opening float, cash paid out and the cash counted. The app works out the expected cash from today's cash sales and shows whether the drawer is balanced, over or short. Each day's count is saved, and the owner sees the last two weeks of counts. Staff can open Close Day to count the drawer and see the expected amount only after saving.
- Export for your books (owner only): an Export menu on Sales, Expenses and Reports downloads a month of every sale (items, total, how it was paid, who rang it up), every expense, or daily totals (revenue, money in by method, expenses, drawer count) as a spreadsheet for BIR records or an accountant.
- The sample business now includes payment methods for every paid sale and a week of drawer counts.
- Payment methods and drawer counts need `npm run db:apply-manual` once for the new sale_payments and day_closes tables (0015). Until then the app works as before and these simply aren't saved.
- POS cash received: tap Exact or a likely bill (₱350, ₱400, ₱500, ₱1,000 and so on) or type an amount, and the checkout shows the change or how much is short. The receipt prints Cash and Change.
- Split payments: on the POS, pick "Split" to take one sale in up to four methods (for example ₱300 cash and the rest by GCash). The receipt, the Sales list, the money-in totals and the export show each part. Editing a split sale's amount keeps the split and moves the difference onto the last part.
- Receipt numbers: every sale, including online orders and unpaid tabs, gets the next number in an unbroken series (000000001, 000000002 and so on), shown on the receipt, in the Sales list and in the export. Deleting a sale voids its number instead of freeing it, so the series never has a gap.
- Receipt details in Settings (owner only): registered name, TIN, business address, BIR permit (PTU) number and a footer line, all printed on the receipt. Without a PTU number the slip is titled "Receipt" and says it is not an official sales invoice.
- Z-reading (owner only): a printable end-of-day report from Close Day with the first and last receipt number, gross sales, voids, net sales, VAT, sales by channel, money in by method, unpaid tabs, the drawer count and the running grand total. Pick any past day from the date box.
- The sample business now has receipt numbers for every sale and sample receipt details.
- Receipt numbers, voids and receipt details need `npm run db:apply-manual` once for the new tables (0016; the same run also covers 0014 and 0015). Until then sales save as before, just without a number.
- Senior citizen and PWD discount on the POS: pick Senior or PWD, type the name and ID number, and say how many of the diners hold the card. The 20% comes off their share of the bill, and for a VAT-registered business the 12% VAT comes off that share first. It can't be combined with another discount. The receipt shows the VAT taken off, the 20% discount, VAT-exempt sales, the cardholder's name and ID, and a signature line.
- Reprint any receipt from the Sales page with the new printer button. The copy says REPRINT with the time, and each reprint is noted in the activity log in Settings.
- The Z-reading lists senior citizen, PWD and other discounts, service charges and VAT-exempt sales for the day, and the VAT lines leave out the exempt share.
- The sales export adds the discount type, discount, service charge, VAT-exempt amount and the senior or PWD name and ID number for each sale.
- Senior and PWD sales show a Senior or PWD pill with the last four characters of the ID in the Sales list.
- Senior and PWD discounts need `npm run db:apply-manual` once for the new sale_adjustments table (0017; the same run covers 0014 to 0016). Until then the Senior and PWD buttons stay switched off, and other discounts and service charges work as before.
- The sidebar shows how many ingredients are at or below their low-stock level next to Inventory.
- Senior and PWD sales book (owner only): Close Day has a new "Senior & PWD book" page listing every senior citizen and PWD sale for a month, with the receipt number, cardholder's name and ID, the gross, the VAT taken off, the 20% discount and what was paid, plus totals for seniors, PWD and the month. Print it or download it as a spreadsheet; the Export menu has it too.
- X-reading: opening today's report before the drawer is counted now shows it as an X-reading, the day so far. It becomes the Z-reading once the day is closed.
- The sample business now has a few senior and PWD tables with their discounts and made-up cardholders.

### Changed
- Receipts and the Z-reading show centavos (₱62.50), and the POS and Sales list show them whenever a total isn't whole pesos, so a senior or PWD bill adds up exactly.
- A senior or PWD sale's amount can't be edited afterwards, because the discount and the VAT split depend on it. Delete it and ring it up again instead. Other fields can still be edited.
- The receipt no longer prints "Official Receipt" with a made-up number. A slip from an app without a BIR permit can't be an official receipt, so the title now follows the PTU number in Settings.
- The AI chat bubble no longer shows on the POS and kitchen screens, where it sat on the Charge button.
- Dishes switched off the menu show "Off menu" and fade in the list instead of saying "Available". The sold-out pill reads "Sold out today" and Available is green.
- On a phone, the POS header drops the business name and clock so search fits, and the top Today bar stays on one line.
- The Menu QR button moves into the page header on both tabs, away from the AI chat bubble.
- Labor % on the dashboard now counts wages from this month's shifts that no payroll run covers yet, and says how much is not yet on payroll.
- The Employees status pill fits its text, and Settings sits in the middle of the page.

### Fixed
- Editing a POS sale that had a discount or service charge no longer resets its total to the items' full price. Its items stay as rung up, and only the total, channel, note and paid status can change.
- Two people confirming the same online order at once could record its payment twice. The order is now locked while it is confirmed.

### Security
- The POS total is now worked out again on the server from the dishes' prices, the discount and the service charge, and a sale whose total doesn't match is refused. Before, the server took the total the browser sent.
- Deleting the account also removes the staff sign-ins on it, so a former staff member can't sign in to an empty account.
- The close-out email and the daily digest escape customer, dish and vendor names, so a name typed on the public online menu can't add links or markup to the owner's email.
- Rejecting an online order is owner only, like deleting a sale. Staff still confirm orders.
- Exported spreadsheets turn text that starts like a formula (for example a customer name beginning with "=") into plain text, so it can't run when the file is opened.


### Added
- Staff logins (Pro): a Team page under People where the owner invites a cashier or kitchen lead by email, copies or cancels the sign-up link, and removes a login later. The invitee signs up with that email, confirms it, and sees "Join {business}" on the set-up page. Needs `npm run db:apply-manual` once for the new staff_invites table (0014).
- Sample business "Kusina ni Aling Nena (Sample)": a Filipino carinderia with 20 dishes and recipes, 33 ingredients from 5 suppliers (some low or out of stock), a month of sales across dine-in, takeout and delivery with a few open tabs, expenses, 4 staff with shifts and a payroll run, waste logs and opening and closing checklists. `npm run db:seed-demo -- --email <owner email>` adds it as a separate venue on an existing account; `--fresh` rebuilds it.
- Edit a logged sale: a pencil on each counter sale opens it in the same form to fix the channel, items, total, note or paid status. Stock follows the change, and each edit is recorded in the activity log. Online orders still change only through Confirm or Reject.
- Reorder list on Inventory: every low or out-of-stock ingredient, grouped by supplier, with how much to order (enough to get back to twice the low-stock level) and an estimated cost. "Copy order" writes a message ready to send to the supplier, and "Mark received" opens the delivery form already filled in.
- Receive Delivery can filter by supplier, lists low items first, and takes what was paid per line. A price updates that ingredient's cost per unit, so dish costs follow the latest price, and the delivery can be added to Expenses as one Ingredients entry.
- Deliveries now show in the Inventory movement history alongside manual adjustments.
- Sales and Expenses rows say who rang up or logged each one, once the account has more than one login.

### Security
- Signed-out visitors are now sent to the login page before any app page loads. The old check treated every address as the public home page, so only each page's own login check stood in the way. The landing page, legal pages, the public order page, sign-in links, payment webhooks and SEO files stay open; signed-out API calls get a plain 401.
- Email sign-in links only return to a page on Tenda Pro. A crafted link could previously send someone to another site after confirming.
- Owner-only actions are now checked on the server, not just hidden: settings (except your own profile), team, employees, payroll, suppliers, menu and ingredient edits, shift edits, deleting sales, expenses and waste, close-day email, AI assistant, billing and adding or removing venues. Staff can still ring up sales, log expenses, waste and deliveries, adjust stock, mark dishes sold out, run checklists and use the kitchen screen.
- Staff no longer see Employees, Shifts, Payroll or Suppliers (pay rates, payouts and supplier costs); those pages send them to the dashboard. Settings shows staff only their profile, appearance and install.
- The daily digest email goes to owners only, so a staff login never gets the revenue summary.
- Food cost on a sale is worked out on the server from the dish recipes; the browser's figure is ignored. Editing a sale keeps the cost already recorded for dishes that stay on it.
- Staff no longer see costs, profit or edit controls: the dashboard drops profit, expenses, cashflow and close of day; Menu, Inventory and Waste hide cost per unit, estimated loss and the add, edit and delete buttons; the AI assistant and the top money ticker are owner only. Editing a past sale is owner only, like deleting one.

### Changed
- Expenses opens on This month instead of All time.
- Shifts' hours and pay cards follow the week shown in the grid instead of every shift ever logged.
- Reports calls revenue minus expenses "Net Profit", matching the dashboard.
- Default opening and closing checklists use wording that fits any food business (rice, containers, condiments, cooking or brewing), not only a coffee shop.
- Sales loads only the chosen period (This month by default) and the newest 50 sales in it, with "Show 50 older sales" for more, so the page stays fast as history grows. The header's entry count and total still cover the whole period, and switching period remembers your last choice.
- The "Pre-fill" option at sign-up now loads a starter version of the sample carinderia (menu, stock, suppliers, a week of sales and checklists) in place of the small coffee-shop demo.
- The Settings upgrade card now says 14-day free trial, matching the trial's real length.
- App design system v2: every button shares one 12px corner, fields match it, and keyboard focus shows a soft accent halo. Light themes get white fields, white secondary buttons and calmer, warmer shadows.
- Status chips (sales channel, stock level, shift state, categories) are now true pills, and the filter rows on Sales and Expenses are rounded chips with a dark active state. The Reports leaderboard toggle is a proper segmented control.
- On light themes the active sidebar item is a white key with a hairline instead of a tinted bar, the sidebar edge is a plain hairline, and modal backdrops are a soft veil instead of near-black.
- Checklists and Suppliers headers now match the other pages.
- Landing page redesigned on a light brand theme (Tenda Light): warm white canvas, orange gradient accents, calmer static backdrop, white cards with soft shadows, a dark closing call to action.
- Theme showcase now previews the picked theme inside one dashboard card instead of recolouring the whole page, with real theme names.
- Screenshot frames and the lightbox show the address that serves the app instead of tenda.ph.
- Pricing is centred with the Pro plan highlighted; footer links to Terms and Privacy.
- Tenda Light is now a dashboard theme (21 in all) and the default: new accounts, and any device with no saved theme, open in it. Onboarding no longer switches the theme by business type; Ember stays available in Settings.
- Cards, shadows and the active menu item get soft warm shadows on Tenda Light instead of the dark-screen ones.

### Security
- Kitchen Display is now locked to Pro in its actions as well as on the page, so a Basic account can't read or move kitchen tickets directly.
- A free trial can be taken only once per account. An account that has paid before can no longer start a new trial after its plan ends, and two quick clicks cannot both start one.
- AI chat checks every message: at most 4,000 characters each, only the last 20 messages are sent on, and token use is added in the database so chats sent at the same moment all count toward the daily limit, including ones that fail partway.
- Suppliers is now locked to Pro on the page and in its actions, like the other Pro sections.
- Setting up a business now uses the signed-in user's own id and email. Before, the browser sent them, so anyone could create accounts and 14-day Pro trials in someone else's name. Business name, contact number and theme are checked too.
- Pro-only actions (employees, payroll, waste log, shifts) are now checked on the server as well as hidden in the menu, so a Basic account can't call them directly.
- The Inventory page now applies the Basic plan's 15-ingredient cap, as the Menu page already did.
- A subscription request is filed under the signed-in user's email, so an admin activation upgrades the right account. Receipt links must point to our own storage.
- Payroll runs only accept employees from the same venue, and sales only accept dishes from the same venue.

### Fixed
- Suppliers showed 0 ingredients for every supplier; the count now reads each supplier's own ingredients.
- The kitchen screen's "synced" time showed in UTC after a reload; it now shows local time once the page is in the browser.
- Checklists no longer flash a React hydration error near midnight; the date header uses Manila time on both server and browser.
- Settings said "You're on Tenda Pro Pro".
- "Start 14-day free trial" no longer shows on locked Pro pages, Analytics or Settings for an account that has paid before. The server already refused those trials, so the button only led to an error.
- Opening Checklists for the first time in two tabs at once, or tapping Start twice, no longer fails with a server error.
- Checklists count "today" in the venue's own time zone instead of always Manila.
- "Settle all" on Sales now shows the count and amount of every open counter tab it will mark paid. Before, it showed only the tabs in the selected period while settling all of them.
- Dashboard, the daily summary email and the AI assistant now count a day from midnight at the venue. Before, the server's UTC clock made Manila days start at 8 AM, so sales rung up before 8 counted toward the day before.
- Deleting an ingredient that a recipe uses now says which dishes use it, instead of failing with a server error.
- PayMongo live payments: webhooks signed in live mode (`li`) are now accepted. Before, only test-mode signatures passed, so real payments would not have upgraded anyone.
- The PayMongo webhook applies each payment once, even when PayMongo sends it again, and an early renewal adds to the days already paid for instead of replacing them.
- After checkout, PayMongo returns customers to the live site instead of localhost when NEXT_PUBLIC_APP_URL isn't set.
- Deleting a venue works when it has recipes or payroll (it failed on those before), and runs in one transaction. Deleting an account now removes every venue on it, not only the open one.
- Deleting a pending online order no longer adds stock back that was never taken out. The same dish on two lines of one order now takes out stock for both.
- Online orders can't be flipped to paid or unpaid from the sales list (that skipped the stock update); they use Confirm or Reject. Confirming an order that was already handled now says so.
- Logging a sale checks the channel, quantities, line count and total on the server.
- Error messages no longer show raw database errors when adding or deleting a venue.
- PayMongo checkout now charges the advertised prices: ₱399/month and ₱4,000/year (were ₱10 and ₱300 test amounts). Receipt name reads "Tenda Pro" instead of "Tenda Pro Pro".
- Landing copy matches the app: 14 days of Pro at signup (was "No trial period"), 20 themes everywhere (was 21+4, 25 and 36), free plan labelled "Basic · Free" to match Settings and the FAQ.
- Public links, emails, sitemap, robots and the social image use `NEXT_PUBLIC_SITE_URL`, defaulting to tenda-pro.vercel.app, because tenda.ph is not connected yet.

### Removed
- Unused `activatePlan` server action, which could switch an account to Pro without payment.

### Added
- `GET /api/health` liveness endpoint — returns `{ status, time }` for uptime monitors
- Loading skeleton (`loading.tsx`) for all dashboard modules — eliminates blank-screen flashes on navigation

### Changed

**UI Polish — Phase 1 (design tokens)**
- Global CSS custom properties: `--ease-out`, `--ease-spring`, `--dur-fast/base/slow`, `--elev-1/2/3`, spacing tokens
- Utility classes: `.lift` (card hover elevation), `.press` (scale 0.97 active), `.content-in` (opacity fade-in), `.live-dot` (ember breathe pulse), `.card-glow`, `.glass`

**UI Polish — Phase 2 (motion & feedback)**
- Dashboard KPI cards, target/budget bars, and channel breakdown bars animate in with GPU-accelerated `bar-enter` keyframe
- POS category tabs, dish tiles, qty buttons, channel/discount/service buttons all have `active:scale` press feel
- Reports month pills, sort toggles, bar charts, and donut chart have `bar-enter` + `content-in` on month switch (React key re-mount)
- All `btn-primary` elements app-wide gain press feel via `:active` CSS (no JS required)

**UI Polish — Phase 3 (all pages)**
- `active:scale-[0.97/0.95/0.9]` applied to every interactive button across KDS, Sales, Expenses, Inventory, Checklists, Shifts, Waste, Payroll, Employees, Menu, Suppliers, Settings, Close-Day, and Analytics
- KDS kanban bump buttons (Start / Ready / Served / Reopen) have tactile press on tap
- `lift` hover elevation added to all `glass card-glow` card components sitewide (37 instances)

**Landing page**
- Replaced all CSS/JSX mock app showcases with 18 real Playwright screenshots captured from the smoke account (Café Lina, ember theme, 1440×900 @2x)
- Screenshots show real smoke-test data across every module — "actual data, actual design"
- Gallery description updated to reflect real-screenshot sourcing

---

## [0.1.0] - 2026-06-01

Initial public release of Tenda Pro — the all-in-one operating dashboard for Philippine restaurants and cafés.

### Added

**Core dashboard**
- KPI cards: revenue today/month, food cost %, gross margin, low-stock count
- 30-day cashflow chart (revenue vs. expenses)
- Today's top sellers and AI-powered daily push

**Sales & POS**
- Sales log with item picker, channel badges, period filters
- Full POS client: dish grid by category, order builder, VAT-aware receipt, table number, discount/service charge
- Kitchen Display System (KDS): 3-column kanban (New / Preparing / Ready), Web Audio bell, 5-second polling
- Online ordering: public QR menu doubles as self-service cart; GCash payment flow; owner inbox for confirmation

**Menu & Inventory**
- Ingredients CRUD with cost, stock, low-stock threshold, supplier linking
- Recipe builder with automatic margin calculation
- Menu Engineering Quadrant (Stars / Plowhorses / Puzzles / Dogs) — Pro
- Inventory tracking with CSV export — Pro

**Operations**
- Waste log: ingredient spoilage tracking with estimated cost
- Opening/closing checklists with per-venue templates
- Close-day summary: top sellers, expenses, waste, open tabs, email report via Brevo

**People**
- Employee management: add/edit/toggle active, pay type (daily/monthly/hourly)
- Shift & attendance tracking: clock-in/out, overtime, late hours
- Payroll runs: per-employee gross/deductions/net, pull-from-shifts automation

**Finance & Reports**
- Expense logging with categories and recurring expense support
- Supplier management
- Reports: donut charts, 90-day revenue trend, day-of-week performance, 7-day forecast, monthly P&L — Premium
- Daily digest emails with AI-generated insights

**Accounts & Billing**
- Free tier (1 venue, limited AI tokens) and Pro tier (₱399/mo via PayMongo)
- 14-day free trial; in-app plan upgrade from ProLockPage
- Admin members view

**Design & UX**
- 25 themes (ember default, sage-dark, espresso, citrus, and 22 more)
- Geist Sans typography; Geist Mono for all numbers and currency
- Command palette (⌘K) with fuzzy search across pages and actions
- Animated app intro (cart roll-in, session-gated)
- PWA-ready: service worker, manifest, app icons

**Developer**
- Next.js 15 App Router, TypeScript, Tailwind v4, Drizzle ORM, Supabase Auth
- Brevo SMTP for transactional email
- Playwright e2e smoke tests; Vitest unit test suite
- Seed tool with 7 business-type themes (café, pizzeria, karinderya, boba, burger, bakery, ramen)
- Marketing pipeline: flyer, A4 brochure, Facebook post templates

---

[unreleased]: https://github.com/rjamscxx/sizzle-app/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/rjamscxx/sizzle-app/releases/tag/v0.1.0
