import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { CmsUnavailableState } from '@/components/ui/CmsUnavailableState';
import { FinalCta } from '@/sections/home/FinalCta';
import {
  getPublicIndustriesState,
  getPublicServiceBySlugState,
} from '@/lib/api/publicContent';
import { CheckCircle2, ArrowRight } from 'lucide-react';
import { resolveSiteUrl } from '@/lib/config/site';

export const dynamic = 'force-dynamic';

function getProcessGridClassName(stepCount: number): string {
  if (stepCount <= 1) {
    return 'grid grid-cols-1 max-w-xl gap-6';
  }
  if (stepCount === 2) {
    return 'grid grid-cols-1 sm:grid-cols-2 gap-6';
  }
  if (stepCount === 3) {
    return 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6';
  }
  return 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6';
}

const serviceImageMap: Record<string, string> = {
  'public-relations': '/assets/work/newsroom.webp',
  'media-relations': '/assets/work/media-interview.webp',
  'corporate-communications': '/assets/work/corporate-event.webp',
  'thought-leadership': '/assets/work/thought-leadership.webp',
  'crisis-communications': '/assets/work/crisis-communication.webp',
  'brand-positioning': '/assets/work/brand-positioning.webp',
  'reputation-management': '/assets/work/crisis-communication.webp',
  'content-development': '/assets/work/newsroom.webp',
  'digital-communications': '/assets/work/thought-leadership.webp',
};

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const lookup = await getPublicServiceBySlugState(slug);

  if (lookup.status === 'not_found') {
    return { title: 'Service Not Found | Kalka Co.' };
  }
  if (lookup.status === 'unavailable') {
    return { title: 'Advisory Practice Temporarily Unavailable | Kalka Co.' };
  }

  const service = lookup.data;
  const canonicalUrl = `/services/${slug}`;
  const imageUrl = service.heroImage || serviceImageMap[slug] || '/assets/social/og-default.jpg';
  const title = service.seoTitle || `${service.name} — Advisory Practice | Kalka Co.`;
  const description = service.seoDescription || service.shortDescription;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: resolveSiteUrl(canonicalUrl),
      images: [
        {
          url: imageUrl,
          alt: `${service.name} Practice at Kalka Co. Media Consultancy`,
        },
      ],
      type: 'article',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [imageUrl],
    },
  };
}

export default async function ServiceDetailPage({ params }: Props) {
  const { slug } = await params;
  const [lookup, industriesResult] = await Promise.all([
    getPublicServiceBySlugState(slug),
    getPublicIndustriesState(),
  ]);

  if (lookup.status === 'not_found') {
    notFound();
  }

  if (lookup.status === 'unavailable') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between">
        <Navbar />
        <main id="main-content" className="flex-1 flex items-center justify-center py-20 px-4">
          <CmsUnavailableState
            title="Advisory Practice Temporarily Unavailable"
            description="We are unable to retrieve live practice details right now. Please refresh shortly or contact our advisory desk."
            backHref="/services"
            backLabel="Return to Services"
          />
        </main>
        <Footer />
      </div>
    );
  }

  const service = lookup.data;
  const heroVisual = service.heroImage || serviceImageMap[slug];
  const isExternalVisual = Boolean(
    heroVisual && (heroVisual.startsWith('http://') || heroVisual.startsWith('https://'))
  );

  const publishedIndustries = industriesResult.status === 'ok' ? industriesResult.data : [];

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col justify-between">
      <Navbar />

      <main id="main-content" className="flex-1">
        {/* Service Hero */}
        <section className="bg-navy-deep text-white pt-10 pb-12 sm:pt-12 sm:pb-14 lg:pt-14 lg:pb-16 border-b border-navy-border text-left relative overflow-hidden">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <Breadcrumbs
              items={[
                { label: 'Services', href: '/services' },
                { label: service.name },
              ]}
              className="mb-5 [&_a]:text-slate-400 [&_span]:text-gold"
            />

            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold tracking-wider uppercase text-gold py-1 px-3 rounded-full bg-gold/10 border border-gold/25 font-mono">
                {service.category}
              </span>
              {service.badge && <Badge variant="gold">{service.badge}</Badge>}
            </div>

            <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white max-w-4xl leading-[1.15]">
              {service.name}
            </h1>

            {service.tagline && (
              <p className="text-base sm:text-lg lg:text-xl text-slate-300 max-w-3xl leading-relaxed font-light">
                {service.tagline}
              </p>
            )}
          </div>
        </section>

        {/* Overview & Capabilities */}
        <section className="py-12 sm:py-16 lg:py-20 bg-white border-b border-slate-200 text-left">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
              {/* Left Overview */}
              <div className="lg:col-span-7 space-y-6">
                <span className="text-xs font-semibold uppercase tracking-widest text-gold-dark block">
                  Practice Overview
                </span>
                <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-navy leading-tight">
                  Strategic Scope &amp; Narrative Impact
                </h2>
                <p className="text-base sm:text-lg text-slate-700 leading-relaxed font-light whitespace-pre-line">
                  {service.fullDescription}
                </p>

                {service.capabilities.length > 0 && (
                  <div className="pt-6 border-t border-slate-200 space-y-4">
                    <h3 className="font-serif text-xl font-semibold text-navy">
                      Core Practice Capabilities
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {service.capabilities.map((cap) => (
                        <div
                          key={cap}
                          className="flex items-start gap-2.5 p-3 rounded bg-slate-50 border border-slate-200 text-sm font-medium text-slate-800"
                        >
                          <CheckCircle2 className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                          <span>{cap}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Sidebar */}
              <div className="lg:col-span-5 space-y-6">
                {heroVisual && (
                  <div className="relative h-56 w-full rounded-lg overflow-hidden border border-slate-200 shadow-sm bg-slate-100">
                    <Image
                      src={heroVisual}
                      alt={`${service.name} practice at Kalka Co.`}
                      fill
                      unoptimized={isExternalVisual}
                      className="object-cover"
                      sizes="(max-width: 1024px) 100vw, 400px"
                      priority
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-navy-deep/60 via-transparent to-transparent pointer-events-none" />
                    <div className="absolute bottom-3 left-4 right-4 text-white">
                      <span className="text-xs font-mono uppercase tracking-wider text-gold block font-semibold">
                        Advisory Practice
                      </span>
                      <span className="text-sm font-serif font-semibold">{service.name}</span>
                    </div>
                  </div>
                )}

                <div className="p-8 rounded bg-slate-50 border border-slate-200 space-y-6">
                  {service.relatedIndustries.length > 0 && (
                    <>
                      <h3 className="font-serif text-xl font-semibold text-navy">
                        Related Sector Practices
                      </h3>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        This advisory capability is frequently deployed across our sector practices:
                      </p>
                      <div className="space-y-2">
                        {service.relatedIndustries.map((indRef) => {
                          const normalized = indRef.trim().toLowerCase();
                          const matchedIndustry = publishedIndustries.find(
                            (pub) =>
                              pub.slug.toLowerCase() === normalized ||
                              pub.name.toLowerCase() === normalized
                          );

                          if (matchedIndustry) {
                            return (
                              <Link
                                key={indRef}
                                href={`/industries/${matchedIndustry.slug}`}
                                className="flex items-center justify-between p-3 bg-white border border-slate-200 rounded text-xs font-semibold text-navy hover:border-gold hover:text-gold-dark transition-colors"
                              >
                                <span>{matchedIndustry.name}</span>
                                <ArrowRight className="w-3.5 h-3.5 text-gold-dark" />
                              </Link>
                            );
                          }

                          return (
                            <div
                              key={indRef}
                              className="p-3 bg-white border border-slate-200 rounded text-xs font-semibold text-navy"
                            >
                              {indRef}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}

                  <div className={service.relatedIndustries.length > 0 ? 'pt-4 border-t border-slate-200' : ''}>
                    <Link
                      href={`/contact?service=${encodeURIComponent(service.slug)}&serviceName=${encodeURIComponent(service.name)}`}
                      className="block w-full"
                    >
                      <Button variant="gold" size="md" className="w-full justify-center">
                        Consult with Practice Lead
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Methodology Process */}
        {service.process.length > 0 && (
          <section className="py-20 lg:py-28 bg-slate-50/60 border-b border-slate-200 text-left">
            <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
              <div>
                <span className="text-xs font-semibold uppercase tracking-widest text-gold-dark block mb-2">
                  Execution Methodology
                </span>
                <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-navy">
                  How We Deliver {service.name}
                </h2>
              </div>

              <div className={getProcessGridClassName(service.process.length)}>
                {service.process.map((step) => (
                  <div key={`${step.step}-${step.title}`} className="p-6 bg-white border border-slate-200 rounded space-y-3">
                    <span className="font-serif text-2xl font-bold text-gold-dark">
                      {step.step}
                    </span>
                    <h4 className="font-serif text-lg font-semibold text-navy">
                      {step.title}
                    </h4>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {step.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        <FinalCta />
      </main>

      <Footer />
    </div>
  );
}
