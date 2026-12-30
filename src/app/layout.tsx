import type { Metadata, Viewport } from 'next';
import { Archivo } from 'next/font/google';
import { THEME_SCRIPT } from '@/components/theme/theme-switch';
import { PALETTE_SCRIPT } from '@/lib/palette';
import { SHOP_OPEN } from '@/lib/shop-mode';
import './globals.css';

/** One family, two widths: Archivo (body) and Archivo at 125% width (headings, hero numeral). */
const archivo = Archivo({
  subsets: ['latin'],
  axes: ['wdth'],
  variable: '--font-archivo',
  display: 'swap',
});

const SITE_URL = (process.env.SITE_URL || 'https://extreme-sales-services.vercel.app').replace(/\/+$/, '');

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'AC service, repair, AMC and new ACs in Mumbai | Extreme Sales & Services',
    template: '%s | Extreme Sales & Services',
  },
  description: SHOP_OPEN
    ? 'Book AC servicing, gas charging, repairs and installation, compare AMC plans and buy new ACs in Mumbai, Thane and Navi Mumbai. Prices shown with GST.'
    : 'Book AC servicing, gas charging, repairs and installation, compare AMC plans and ask for a price on a new AC in Mumbai, Thane and Navi Mumbai. Service and AMC prices shown with GST.',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/brand/ess-icon-192.png', type: 'image/png', sizes: '192x192' },
    ],
    apple: '/brand/ess-apple-touch-icon-180.png',
  },
  openGraph: {
    type: 'website',
    siteName: 'Extreme Sales & Services',
    images: [{ url: '/brand/ess-og-image-1200x630.png', width: 1200, height: 630 }],
    locale: 'en_IN',
  },
};

export const viewport: Viewport = {
  themeColor: '#ffffff',
};

/**
 * Only the document: fonts, theme and the skip link. The public site's menu and footer live in
 * (site)/layout.tsx; the admin area has its own layout. Each of them provides <main id="main">.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Light by default; the inline scripts apply a saved dark choice and colour set before the first paint.
    <html lang="en-IN" data-theme="light" className={archivo.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: PALETTE_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased">
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
