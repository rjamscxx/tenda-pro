import { ImageResponse } from 'next/og'
import { type NextRequest } from 'next/server'
import {
  BRAND,
  CART_HANDLE,
  CART_HANDLE_WIDTH,
  CART_BASKET,
  CART_BASKET_ROUND,
  CART_TREND,
  CART_TREND_WIDTH,
  CART_WHEELS,
  BADGE_MARK_TRANSFORM,
} from '@/lib/brand'

export const runtime = 'edge'

export function GET(req: NextRequest) {
  const size = Math.min(512, Math.max(16, parseInt(req.nextUrl.searchParams.get('size') ?? '192', 10)))
  const r = Math.round(size * 0.22)

  // Brand tile + cart mark, from the same geometry as TendaLogo (lib/brand.ts).
  // Satori has no SVG masks, so the rising sales line is drawn in the tile's
  // orange on top of the white basket, which reads the same as a cut-out.
  const pad = size * 0.05
  const inner = size - pad * 2

  return new ImageResponse(
    (
      <div
        style={{
          width: size,
          height: size,
          background: `linear-gradient(135deg, ${BRAND.light} 0%, ${BRAND.base} 50%, ${BRAND.deep} 100%)`,
          borderRadius: r,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg width={inner} height={inner} viewBox="0 0 32 32" fill="none">
          <g transform={BADGE_MARK_TRANSFORM}>
            <path d={CART_HANDLE} stroke="white" strokeWidth={CART_HANDLE_WIDTH} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <path d={CART_BASKET} fill="white" stroke="white" strokeWidth={CART_BASKET_ROUND} strokeLinejoin="round" />
            <path d={CART_TREND} stroke={BRAND.base} strokeWidth={CART_TREND_WIDTH} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            {CART_WHEELS.map((w) => (
              <circle key={w.cx} cx={w.cx} cy={w.cy} r={w.r} fill="white" />
            ))}
          </g>
        </svg>
      </div>
    ),
    { width: size, height: size }
  )
}
