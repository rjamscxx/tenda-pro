// Public address of the app. tenda.ph is not connected yet, so the default is
// the Vercel address that does load. Set NEXT_PUBLIC_SITE_URL once a custom
// domain is live and every link, email and SEO tag follows it.
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? 'https://tenda-pro.vercel.app'
).replace(/\/+$/, '')

export const SITE_HOST = SITE_URL.replace(/^https?:\/\//, '')
