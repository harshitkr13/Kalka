import type { Metadata } from 'next';
import { Inter, Outfit } from 'next/font/google';
import './globals.css';
import { ToastProvider } from '@/components/ui/Toast';
import { GoogleAnalytics } from '@/components/analytics/GoogleAnalytics';
import { OrganizationJsonLd } from '@/components/seo/JsonLd';
import { FloatingWhatsAppButton } from '@/components/ui/FloatingWhatsAppButton';
import { SiteSettingsProvider } from '@/contexts/SiteSettingsContext';
import { BackendAvailabilityProvider } from '@/contexts/BackendAvailabilityContext';
import { getPublicSettingsForLayout } from '@/lib/api/publicContent';
import {
  getSiteUrl,
  getSiteUrlObject,
  isSearchIndexingEnabled,
} from '@/lib/config/site';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const outfit = Outfit({
  subsets: ['latin'],
  variable: '--font-outfit',
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  const settingsState = await getPublicSettingsForLayout();
  const s = settingsState.status === 'found' ? settingsState.data : null;
  const siteTitle =
    s?.seoDefaults?.title || 'Kalka Co. Media Consultancy — Strategic Communication. Lasting Impact.';
  const siteName = s?.siteName || 'Kalka Co. Media Consultancy';
  const siteDesc =
    s?.seoDefaults?.description ||
    'Kalka Co. Media Consultancy is a premier strategic communications and public relations consultancy helping businesses, brands, organizations and industry leaders build visibility, strengthen reputation and create lasting impact.';
  const ogImageUrl = s?.seoDefaults?.ogImage || '/assets/social/og-default.jpg';
  const siteUrl = getSiteUrl();
  const allowIndexing = isSearchIndexingEnabled();

  return {
    metadataBase: getSiteUrlObject(),
    title: {
      template: `%s | ${siteName}`,
      default: siteTitle,
    },
    description: siteDesc,
    alternates: {
      canonical: './',
    },
    icons: {
      icon: [
        { url: '/assets/brand/favicon.ico', sizes: 'any' },
        { url: '/assets/brand/favicon.png', type: 'image/png' },
      ],
      apple: '/assets/brand/apple-touch-icon.png',
    },
    openGraph: {
      title: siteTitle,
      description: siteDesc,
      url: siteUrl,
      siteName,
      images: [
        {
          url: ogImageUrl,
          width: 1731,
          height: 909,
          alt: siteName,
        },
      ],
      locale: 'en_US',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: siteTitle,
      description: siteDesc,
      images: [ogImageUrl],
    },
    robots: allowIndexing
      ? {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            'max-video-preview': -1,
            'max-image-preview': 'large',
            'max-snippet': -1,
          },
        }
      : {
          index: false,
          follow: false,
          nocache: true,
          googleBot: {
            index: false,
            follow: false,
            noimageindex: true,
          },
        },
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const settingsState = await getPublicSettingsForLayout();
  const resolvedSettings = settingsState.status === 'found' ? settingsState.data : null;

  return (
    <html lang="en" className={`scroll-smooth ${inter.variable} ${outfit.variable}`}>
      <head>
        <OrganizationJsonLd settings={resolvedSettings} />
      </head>
      <body className="min-h-screen bg-white text-slate-900 antialiased font-sans flex flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-navy-deep focus:text-gold focus:border focus:border-gold focus:rounded focus:shadow-elevated font-medium text-xs"
        >
          Skip to main content
        </a>
        <SiteSettingsProvider settings={resolvedSettings}>
          <BackendAvailabilityProvider>
            <ToastProvider>
              {children}
              <FloatingWhatsAppButton />
            </ToastProvider>
          </BackendAvailabilityProvider>
        </SiteSettingsProvider>
        <GoogleAnalytics />
      </body>
    </html>
  );
}
