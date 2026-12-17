'use client'

import { useId } from 'react'
import {
  BRAND,
  SQUIRCLE_PATH,
  CART_HANDLE,
  CART_HANDLE_WIDTH,
  CART_BASKET,
  CART_BASKET_ROUND,
  CART_TREND,
  CART_TREND_WIDTH,
  CART_WHEELS,
  BADGE_MARK_TRANSFORM,
} from '@/lib/brand'

interface Props {
  size?: number
  className?: string
  variant?: 'mark' | 'badge'
  /** When true, the wheels spin + the cart gently rolls — used by the intro splash. */
  animated?: boolean
}

// Tenda Pro brand mark: a solid cart with a rising sales line cut out of the
// basket, on a continuous-corner orange tile. Geometry lives in lib/brand.ts so
// the favicon, PWA icon and share image stay identical.
function Cart({ fill, maskId, spin }: { fill: string; maskId: string; spin?: boolean }) {
  return (
    <g fill={fill}>
      <path
        d={CART_HANDLE}
        stroke={fill}
        strokeWidth={CART_HANDLE_WIDTH}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={CART_BASKET}
        stroke={fill}
        strokeWidth={CART_BASKET_ROUND}
        strokeLinejoin="round"
        mask={`url(#${maskId})`}
      />
      {CART_WHEELS.map((w) => (
        <g
          key={w.cx}
          className={spin ? 'tp-wheel' : ''}
          style={{ transformOrigin: `${w.cx}px ${w.cy}px` }}
        >
          <circle cx={w.cx} cy={w.cy} r={w.r} />
        </g>
      ))}
    </g>
  )
}

function TrendMask({ id }: { id: string }) {
  return (
    <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
      <rect width="32" height="32" fill="#fff" />
      <path
        d={CART_TREND}
        stroke="#000"
        strokeWidth={CART_TREND_WIDTH}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </mask>
  )
}

export default function TendaLogo({ size = 24, className = '', variant = 'mark', animated = false }: Props) {
  // Unique ids per instance — several logos on one page (sidebar + venue
  // switcher + intro) would otherwise share gradient/mask ids and break.
  const uid = useId().replace(/:/g, '')
  const g = `tp-bg-${uid}`
  const sheen = `tp-sheen-${uid}`
  const rim = `tp-rim-${uid}`
  const shadow = `tp-sh-${uid}`
  const mask = `tp-trend-${uid}`

  if (variant === 'badge') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} role="img" aria-label="Tenda Pro">
        <defs>
          <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={BRAND.light} />
            <stop offset="0.5" stopColor={BRAND.base} />
            <stop offset="1" stopColor={BRAND.deep} />
          </linearGradient>
          <radialGradient id={sheen} cx="0.3" cy="0" r="0.9">
            <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
            <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={rim} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.45" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.08" />
            <stop offset="1" stopColor="#7C2D12" stopOpacity="0.25" />
          </linearGradient>
          <filter id={shadow} x="-20%" y="-20%" width="140%" height="160%">
            <feDropShadow dx="0" dy="0.5" stdDeviation="0.5" floodColor="#9A3412" floodOpacity="0.35" />
          </filter>
          <TrendMask id={mask} />
        </defs>
        <path d={SQUIRCLE_PATH} fill={`url(#${g})`} />
        <path d={SQUIRCLE_PATH} fill={`url(#${sheen})`} />
        <path
          d={SQUIRCLE_PATH}
          fill="none"
          stroke={`url(#${rim})`}
          strokeWidth="0.6"
          transform="translate(0.3 0.3) scale(0.98)"
        />
        <g transform={BADGE_MARK_TRANSFORM} filter={`url(#${shadow})`}>
          <Cart fill={BRAND.ink} maskId={mask} spin={animated} />
        </g>
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="4 5 25 21" fill="none" className={className} role="img" aria-label="Tenda Pro">
      <defs>
        <linearGradient id={g} x1="4" y1="5" x2="29" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={BRAND.light} />
          <stop offset="1" stopColor={BRAND.deep} />
        </linearGradient>
        <TrendMask id={mask} />
      </defs>
      <Cart fill={`url(#${g})`} maskId={mask} spin={animated} />
    </svg>
  )
}
