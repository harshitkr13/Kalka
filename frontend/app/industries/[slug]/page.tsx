import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { Button } from '@/components/ui/Button';
import { CmsUnavailableState } from '@/components/ui/CmsUnavailableState';
import { FinalCta } from '@/sections/home/FinalCta';
import {
  getPublicIndustryBySlugState,
  getPublicServicesState,
} from '@/lib/api/publicContent';
import { AlertCircle, CheckCircle2, ArrowRight } from 'lucide-react';
import { resolveSiteUrl } from '@/lib/config/site';

export const dynamic = 'force-dynamic';

const industryImageMap: Record<string, string> = {
  'real-estate': '/assets/industries/real-estate.webp',
  'infrastructure': '/assets/industries/infrastructure.webp',
  'corporate-organizations': '/assets/industries/corporate.webp',
  'startups': '/assets/industries/startups.webp',
  'hospitality': '/assets/industries/hospitality.webp',
  'education': '/assets/industries/education.webp',
  'retail': '/assets/industries/retail.webp',
  'healthcare': '/assets/industries/healthcare.webp',
  'public-affairs': '/assets/industries/public-affairs.webp',
  'professional-services': '/assets/industries/professional-services.webp',
};

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const lookup = await getPublicIndustryBySlugState(slug);

  if (lookup.status === 'not_found') {
    return { title: 'Industry Not Found | Kalka Co.' };
  }
  if (lookup.status === 'unavailable') {
    return { title: 'Sector Practice Temporarily Unavailable | Kalka Co.' };
  }

  const industry = lookup.data;
  const canonicalUrl = `/industries/${slug}`;
  const imageUrl = industry.heroImage || industryImageMap[slug] || '/assets/social/og-default.jpg';
  const title = industry.seoTitle || `${industry.name} — Sector Practice | Kalka Co.`;
  const description = industry.seoDescription || industry.heroExcerpt;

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
          alt: `${industry.name} Sector Practice at Kalka Co. Media Consultancy`,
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

export default async function IndustryDetailPage({ params }: Props) {
  const { slug } = await params;
  const [lookup, servicesResult] = await Promise.all([
    getPublicIndustryBySlugState(slug),
    getPublicServicesState(),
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
            title="Sector Practice Temporarily Unavailable"
            description="We are unable to retrieve live sector details right now. Please refresh shortly or contact our advisory desk."
            backHref="/industries"
            backLabel="Return to Industries"
          />
        </main>
        <Footer />
      </div>
    );
  }

  const industry = lookup.data;
  const heroVisual = industry.heroImage || industryImageMap[slug];
  const isExternalVisual = Boolean(
    heroVisual && (heroVisual.startsWith('http://') || heroVisual.startsWith('https://'))
  );

  const publishedServices = servicesResult.status === 'ok' ? servicesResult.data : [];

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col justify-between">
      <Navbar />

      <main id="main-content" className="flex-1">
        <section className="bg-navy-deep text-white pt-10 pb-12 sm:pt-12 sm:pb-14 lg:pt-14 lg:pb-16 border-b border-navy-border text-left relative overflow-hidden">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <Breadcrumbs
              items={[
                { label: 'Industries', href: '/industries' },
                { label: industry.name },
              ]}
              className="mb-5 [&_a]:text-slate-400 [&_span]:text-gold"
            />

            <div>
              <span className="text-xs font-semibold tracking-wider uppercase text-gold py-1 px-3 rounded-full bg-gold/10 border border-gold/25 inline-block font-mono">
                {industry.sectorTag}
              </span>
            </div>

            <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white max-w-4xl leading-[1.15]">
              {industry.name}
            </h1>

            <p className="text-base sm:text-lg lg:text-xl text-slate-300 max-w-3xl leading-relaxed font-light">
              {industry.heroExcerpt}
            </p>
          </div>
        </section>

        <section className="py-12 sm:py-16 lg:py-20 bg-white border-b border-slate-200 text-left">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
              {/* Overview */}
              <div className="lg:col-span-7 space-y-8">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-widest text-gold-dark block mb-2">
                    Sector Dynamics
                  </span>
                  <h2 className="font-serif text-3xl font-semibold text-navy leading-tight mb-4">
                    Navigating Scrutiny, Regulation &amp; Valuation
                  </h2>
                  <p className="text-base text-slate-700 leading-relaxed whitespace-pre-line">
                    {industry.overview}
                  </p>
                </div>

                {/* Challenges (rendered only when populated in CMS) */}
                {industry.keyChallenges.length > 0 && (
                  <div className="space-y-4">
                    <h3 className="font-serif text-xl font-semibold text-navy">
                      Key Sector Communications Challenges
                    </h3>
                    <div className="space-y-3">
                      {industry.keyChallenges.map((ch) => (
                        <div
                          key={ch}
                          className="flex items-start gap-3 p-4 rounded bg-slate-50 border border-slate-200 text-sm text-slate-700"
                        >
                          <AlertCircle className="w-5 h-5 text-gold-dark shrink-0 mt-0.5" />
                          <span>{ch}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Approach */}
                {industry.strategicApproach && industry.strategicApproach !== industry.overview && (
                  <div className="pt-6 border-t border-slate-200">
                    <span className="text-xs font-semibold uppercase tracking-widest text-gold-dark block mb-2">
                      The Kalka Approach
                    </span>
                    <h3 className="font-serif text-2xl font-semibold text-navy mb-3">
                      Strategic Execution Framework
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                      {industry.strategicApproach}
                    </p>
                  </div>
                )}
              </div>

              {/* Sidebar: Tailored Practices */}
              <div className="lg:col-span-5 space-y-6">
                {heroVisual && (
                  <div className="relative h-56 w-full rounded-lg overflow-hidden border border-slate-200 shadow-sm bg-slate-100">
                    <Image
                      src={heroVisual}
                      alt={industry.name}
                      fill
                      unoptimized={isExternalVisual}
                      className="object-cover"
                      sizes="(max-width: 1024px) 100vw, 400px"
                      priority
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-navy-deep/60 via-transparent to-transparent pointer-events-none" />
                    <div className="absolute bottom-3 left-4 right-4 text-white">
                      <span className="text-xs font-mono uppercase tracking-wider text-gold block font-semibold">
                        Sector Focus
                      </span>
                      <span className="text-sm font-serif font-semibold">{industry.name}</span>
                    </div>
                  </div>
                )}

                <div className="p-8 rounded bg-slate-50 border border-slate-200 space-y-6">
                  {industry.relevantServices.length > 0 && (
                    <>
                      <h3 className="font-serif text-xl font-semibold text-navy">
                        Tailored Practice Capabilities
                      </h3>
                      <p className="text-xs text-slate-500">
                        Core communications practices frequently engaged for {industry.name} leadership:
                      </p>
                      <div className="space-y-2">
                        {industry.relevantServices.map((svcRef) => {
                          const normalized = svcRef.trim().toLowerCase();
                          const matchedService = publishedServices.find(
                            (pub) =>
                              pub.slug.toLowerCase() === normalized ||
                              pub.name.toLowerCase() === normalized
                          );

                          if (matchedService) {
                            return (
                              <Link
                                key={svcRef}
                                href={`/services/${matchedService.slug}`}
                                className="flex items-center justify-between p-3 bg-white border border-slate-200 rounded text-xs font-semibold text-navy hover:border-gold hover:text-gold-dark transition-colors"
                              >
                                <span className="flex items-center gap-2">
                                  <CheckCircle2 className="w-4 h-4 text-gold shrink-0" />
                                  <span>{matchedService.name}</span>
                                </span>
                                <ArrowRight className="w-3.5 h-3.5 text-gold-dark" />
                              </Link>
                            );
                          }

                          return (
                            <div
                              key={svcRef}
                              className="flex items-center gap-2 p-3 bg-white border border-slate-200 rounded text-xs font-semibold text-navy"
                            >
                              <CheckCircle2 className="w-4 h-4 text-gold shrink-0" />
                              <span>{svcRef}</span>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}

                  <div className={industry.relevantServices.length > 0 ? 'pt-4 border-t border-slate-200' : ''}>
                    <Link href="/contact" className="block w-full">
                      <Button variant="gold" size="md" className="w-full justify-center">
                        Consult Sector Practice Lead
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <FinalCta />
      </main>

      <Footer />
    </div>
  );
}
