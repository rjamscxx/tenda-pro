import { ImageResponse } from 'next/og'
import { SITE_HOST } from '@/lib/site'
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
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const alt =
  'Tenda Pro — All-in-one operating dashboard for restaurants and cafés'

const CANVAS = '#130A04'
const SURFACE = '#1F1408'
const HAIR = '#3E2810'
const INK = '#F8ECE0'
const INK_3 = '#B88A5D'
const ACCENT = '#F97316'

export default async function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '72px 80px',
          background: CANVAS,
          backgroundImage: `radial-gradient(circle at 12% 18%, rgba(249,115,22,0.18) 0%, rgba(249,115,22,0) 55%), radial-gradient(circle at 92% 96%, rgba(234,88,12,0.10) 0%, rgba(234,88,12,0) 50%)`,
          color: INK,
          fontFamily: 'sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 14,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: `linear-gradient(135deg, ${BRAND.light} 0%, ${BRAND.base} 50%, ${BRAND.deep} 100%)`,
            }}
          >
            <svg width="52" height="52" viewBox="0 0 32 32" fill="none">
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
          <span
            style={{
              fontSize: 36,
              fontWeight: 600,
              letterSpacing: '-0.02em',
              color: INK,
            }}
          >
            Tenda Pro
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 28,
          }}
        >
          <div
            style={{
              fontSize: 96,
              fontWeight: 600,
              lineHeight: 1.02,
              letterSpacing: '-0.04em',
              color: INK,
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ display: 'flex', gap: 24 }}>
              <span>Know your</span>
              <span style={{ color: ACCENT }}>margins.</span>
            </div>
            <div style={{ display: 'flex' }}>
              <span>Run your kitchen.</span>
            </div>
          </div>

          <div
            style={{
              fontSize: 30,
              lineHeight: 1.35,
              color: INK_3,
              maxWidth: 880,
              letterSpacing: '-0.01em',
            }}
          >
            The all-in-one operating dashboard for restaurant and café
            owners in the Philippines.
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: 28,
            borderTop: `1px solid ${HAIR}`,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              fontSize: 22,
              color: INK_3,
            }}
          >
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: '999px',
                background: ACCENT,
                display: 'flex',
              }}
            />
            {SITE_HOST}
          </div>
          <div
            style={{
              display: 'flex',
              gap: 10,
              padding: '10px 18px',
              borderRadius: 999,
              background: SURFACE,
              border: `1px solid ${HAIR}`,
              color: INK,
              fontSize: 20,
              alignItems: 'center',
            }}
          >
            <span
              style={{
                color: ACCENT,
                fontWeight: 600,
                display: 'flex',
              }}
            >
              Free forever
            </span>
            <span style={{ color: INK_3 }}>·</span>
            <span style={{ color: INK }}>Built in PH</span>
          </div>
        </div>
      </div>
    ),
    { ...size },
  )
}
