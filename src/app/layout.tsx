import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import './globals.css'
import ServiceWorkerRegistrar from '@/components/layout/ServiceWorkerRegistrar'
import AppIntro from '@/components/layout/AppIntro'
import { SITE_URL } from '@/lib/site'

// Geist Sans is the UI face — clean, modern, ownable without being loud, and a
// perfect pair with Geist Mono (used for all numbers). The Apple system stack
// stays as the fallback in globals.css's --font-sans, so SF Pro / Segoe still
// render if the web font is slow.
const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'], display: 'swap' })
const geistMono = Geist_Mono({ variable: '--font-mono', subsets: ['latin'], display: 'swap' })

const TITLE = 'Tenda Pro — Know your margins. Run your kitchen.'
const DESCRIPTION =
  'The all-in-one operating dashboard for restaurant and café owners in the Philippines. Track sales, cost recipes, manage staff, and watch inventory — without spreadsheets.'

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: TITLE,
    template: '%s · Tenda Pro',
  },
  description: DESCRIPTION,
  applicationName: 'Tenda Pro',
  keywords: [
    'restaurant management',
    'café POS',
    'food cost',
    'recipe costing',
    'inventory',
    'Philippines',
    'small business',
    'restaurant analytics',
  ],
  category: 'business',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    siteName: 'Tenda Pro',
    title: TITLE,
    description: DESCRIPTION,
    url: '/',
    locale: 'en_PH',
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
  },
  robots: { index: true, follow: true },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Tenda Pro',
  },
  icons: {
    icon: '/api/pwa-icon?size=192',
    apple: [{ url: '/api/pwa-icon?size=180', sizes: '180x180', type: 'image/png' }],
  },
  formatDetection: { telephone: false },
}

export const viewport: Viewport = {
  themeColor: '#F97316',
  width: 'device-width',
  initialScale: 1,
  minimumScale: 1,
}

// Inline pre-paint theme bootstrap. Two behaviors, picked by URL:
// • Landing (`/`): always the light brand theme (tenda-light), so the public
//   site looks the same, premium way for every visitor. The on-page theme
//   showcase previews dashboard themes inside a card only; no cookie write.
// • App (everywhere else): respect the tenda-theme cookie set in Settings.
//   The owner's choice persists across sessions; with no cookie yet (a new
//   account or a new device) the app opens in Tenda Light, the brand theme.
// Runs before the body paints; layout stays static + bf-cache friendly.
const THEME_INIT = `(function(){try{
  var p=location.pathname;
  if(p==='/'||p===''){
    document.documentElement.setAttribute('data-theme','tenda-light');
    return;
  }
  var m=document.cookie.match(/(?:^|; )tenda-theme=([^;]+)/);
  if(m){var v=decodeURIComponent(m[1]);if(/^[a-z][a-z0-9-]{0,30}$/.test(v))document.documentElement.setAttribute('data-theme',v);}else{document.documentElement.setAttribute('data-theme','tenda-light');}
}catch(e){}})();`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body className="h-full">
        {children}
        <AppIntro />
        <ServiceWorkerRegistrar />
      </body>
    </html>
  )
}
