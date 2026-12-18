// Tenda Pro brand mark — one source of truth for every place the logo is drawn
// (TendaLogo, the PWA/favicon route, the social share image, app/icon.svg).
//
// The mark: a solid shopping cart whose basket carries a rising sales line cut
// out of it — "tinda" (to sell) plus the growth the app is for. Everything sits
// on a shared 32-unit grid.

export const BRAND = {
  light: '#FF9F52',
  base: '#F97316',
  deep: '#E2540A',
  ink: '#FFFFFF',
} as const

/** Continuous-corner (superellipse) app-icon shape, 32×32. */
export const SQUIRCLE_PATH =
  'M32.00 16.00L31.98 22.03L31.90 23.94L31.78 25.32L31.61 26.42L31.38 27.34L31.11 28.13L30.77 28.81L30.38 29.41L29.93 29.93L29.41 30.38L28.81 30.77L28.13 31.11L27.34 31.38L26.42 31.61L25.32 31.78L23.94 31.90L22.03 31.98L16.00 32.00L9.97 31.98L8.06 31.90L6.68 31.78L5.58 31.61L4.66 31.38L3.87 31.11L3.19 30.77L2.59 30.38L2.07 29.93L1.62 29.41L1.23 28.81L0.89 28.13L0.62 27.34L0.39 26.42L0.22 25.32L0.10 23.94L0.02 22.03L0.00 16.00L0.02 9.97L0.10 8.06L0.22 6.68L0.39 5.58L0.62 4.66L0.89 3.87L1.23 3.19L1.62 2.59L2.07 2.07L2.59 1.62L3.19 1.23L3.87 0.89L4.66 0.62L5.58 0.39L6.68 0.22L8.06 0.10L9.97 0.02L16.00 0.00L22.03 0.02L23.94 0.10L25.32 0.22L26.42 0.39L27.34 0.62L28.13 0.89L28.81 1.23L29.41 1.62L29.93 2.07L30.38 2.59L30.77 3.19L31.11 3.87L31.38 4.66L31.61 5.58L31.78 6.68L31.90 8.06L31.98 9.97Z'

/** Handle grip and the diagonal that runs into the basket (stroked). */
export const CART_HANDLE = 'M6.2 8.6 H8.4 L9.52 13'
export const CART_HANDLE_WIDTH = 2.3

/** Basket (filled, with a soft stroke of the same colour to round its corners). */
export const CART_BASKET = 'M8.64 11 H26.4 L24.3 18.4 H10.54 Z'
export const CART_BASKET_ROUND = 1.6

/** Rising sales line, cut out of the basket. */
export const CART_TREND = 'M12.7 16 L15.9 13.5 L18.5 15.2 L22.6 12.4'
export const CART_TREND_WIDTH = 1.55

export const CART_WHEELS = [
  { cx: 13.1, cy: 23, r: 2.15 },
  { cx: 22.3, cy: 23, r: 2.15 },
] as const

/** The cart is drawn at 90% inside the badge for optical padding. */
export const BADGE_MARK_TRANSFORM = 'translate(16 16) scale(0.9) translate(-16 -16)'
