import type { Metadata } from 'next';
import { SplashScreen } from '@/components/ui/SplashScreen';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { Hero } from '@/sections/Hero';
import { TrustSection } from '@/sections/home/TrustSection';
import { AboutTeaser } from '@/sections/home/AboutTeaser';
import { ServicesGrid } from '@/sections/home/ServicesGrid';
import { WhyKalka } from '@/sections/home/WhyKalka';
import { IndustriesScroll } from '@/sections/home/IndustriesScroll';
import { ApproachSection } from '@/sections/home/ApproachSection';
import { InsightsSection } from '@/sections/home/InsightsSection';
import { FinalCta } from '@/sections/home/FinalCta';
import {
  getPublicClientsState,
  getPublicIndustriesState,
  getPublicInsightsState,
  getPublicServicesState,
} from '@/lib/api/publicContent';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Kalka Co. Media Consultancy — Strategic Communication. Lasting Impact.',
  description:
    'Kalka Co. Media Consultancy is a strategic communications and public relations consultancy focused on helping businesses, brands, organizations and industry leaders build visibility, strengthen reputation and create meaningful engagement through strategic communication, media relations and reputation management.',
  openGraph: {
    title: 'Kalka Co. Media Consultancy — Strategic Communication. Lasting Impact.',
    description:
      'Strategic communications and public relations consultancy focused on helping businesses, brands, organizations and industry leaders build visibility, strengthen reputation and create meaningful engagement.',
    url: 'https://kalka.co',
    siteName: 'Kalka Co. Media Consultancy',
  },
  alternates: {
    canonical: '/',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Kalka Co. Media Consultancy — Strategic Communication. Lasting Impact.',
    description: 'Strategic communications and public relations consultancy focused on helping businesses, brands, organizations and industry leaders build visibility, strengthen reputation and create meaningful engagement.',
    images: ['/assets/social/og-default.jpg'],
  },
};

export default async function HomePage() {
  // Fetch independent CMS homepage datasets concurrently; each state wrapper handles errors safely
  const [clientsResult, servicesResult, industriesResult, insightsResult] = await Promise.all([
    getPublicClientsState(),
    getPublicServicesState(),
    getPublicIndustriesState(),
    getPublicInsightsState({ limit: 12 }),
  ]);

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* Animated Splash / Intro Screen */}
      <SplashScreen />

      {/* 1. Navigation */}
      <Navbar />

      <main id="main-content" className="flex-1">
        {/* 2. Hero */}
        <Hero
          badge="Strategic Communication. Lasting Impact."
          headline="Building Visibility, Strengthening Reputation, Creating Lasting Impact."
          subheadline="Kalka Co. Media Consultancy is a strategic communications and public relations consultancy focused on helping businesses, brands, organizations and industry leaders build visibility, strengthen reputation and create meaningful engagement through strategic communication, media relations and reputation management."
          primaryCtaLabel="Start a Conversation"
          primaryCtaHref="/contact"
          secondaryCtaLabel="Explore Advisory Practices"
          secondaryCtaHref="/services"
          imageSrc="/assets/home/hero.webp"
          imageAlt="Kalka Co. Media Consultancy strategic communications and public relations"
        />

        {/* 3. Trust / Client Logos */}
        <TrustSection clientsResult={clientsResult} />

        {/* 4. About Kalka Co. */}
        <AboutTeaser />

        {/* 5. Services */}
        <ServicesGrid servicesResult={servicesResult} />

        {/* 6. Why Kalka */}
        <WhyKalka />

        {/* 7. Industries */}
        <IndustriesScroll industriesResult={industriesResult} />

        {/* 8. Approach / Methodology */}
        <ApproachSection />

        {/* 9. Insights */}
        <InsightsSection insightsResult={insightsResult} />

        {/* 10. Final CTA */}
        <FinalCta />
      </main>

      {/* 11. Footer */}
      <Footer />
    </div>
  );
}
