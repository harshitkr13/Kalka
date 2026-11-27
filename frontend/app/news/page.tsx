import type { Metadata } from 'next';
import Link from 'next/link';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { SectionHeader } from '@/components/editorial/SectionHeader';
import { CmsUnavailableState } from '@/components/ui/CmsUnavailableState';
import { SafeMarkdown } from '@/components/editorial/SafeMarkdown';
import { Newspaper, ExternalLink } from 'lucide-react';
import { FinalCta } from '@/sections/home/FinalCta';
import { getPublicNewsState } from '@/lib/api/publicContent';
import { companyConfig } from '@/lib/config/company';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Company News & Announcements | Kalka Co. Media Consultancy',
  description: 'Official company announcements, advisory milestones, and institutional news from Kalka Co. Media Consultancy.',
  alternates: {
    canonical: '/news',
  },
  openGraph: {
    title: 'Company News & Announcements | Kalka Co. Media Consultancy',
    description: 'Official company announcements, advisory milestones, and institutional news from Kalka Co. Media Consultancy.',
    url: 'https://kalka.co/news',
    siteName: 'Kalka Co. Media Consultancy',
    type: 'website',
    images: ['/assets/social/og-default.jpg'],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Company News & Announcements | Kalka Co. Media Consultancy',
    description: 'Official company announcements, advisory milestones, and institutional news from Kalka Co. Media Consultancy.',
    images: ['/assets/social/og-default.jpg'],
  },
};

export default async function NewsPage() {
  const result = await getPublicNewsState();

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col justify-between">
      <Navbar />

      <main id="main-content" className="flex-1">
        <section className="bg-navy-deep text-white pt-10 pb-12 sm:pt-12 sm:pb-14 lg:pt-14 lg:pb-16 border-b border-navy-border text-left relative overflow-hidden">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <span className="text-xs font-semibold tracking-wider uppercase text-gold py-1 px-3 rounded-full bg-gold/10 border border-gold/25 inline-block font-mono">
              Official Updates
            </span>
            <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white max-w-4xl leading-[1.15]">
              Company News &amp; Announcements
            </h1>
            <p className="text-base sm:text-lg lg:text-xl text-slate-300 max-w-3xl leading-relaxed font-light">
              Official firm announcements, practice milestones, and organizational updates from Kalka Co. Media Consultancy.
            </p>
          </div>
        </section>

        <section className="py-12 sm:py-16 lg:py-20 bg-white border-b border-slate-200 text-left">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <SectionHeader
                overline="Newsroom"
                title="Institutional Announcements"
                description="Official dispatches published by Kalka Co. Media Consultancy."
                className="mb-0"
              />
              <Link
                href="/media-mentions"
                className="text-xs font-semibold text-navy hover:text-gold-dark underline underline-offset-4 shrink-0"
              >
                Looking for external press coverage? View Media Mentions &rarr;
              </Link>
            </div>

            {result.status === 'unavailable' ? (
              <CmsUnavailableState
                title="Company News Temporarily Unavailable"
                description="We are unable to retrieve official news dispatches right now. Please refresh in a moment or contact our communications desk."
              />
            ) : result.data.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {result.data.map((item) => (
                  <article
                    key={item.id}
                    className="p-6 bg-slate-50 border border-slate-200 rounded-lg flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      {item.coverImage && (
                        <div className="relative h-44 w-full rounded-md overflow-hidden border border-slate-200 bg-slate-100">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={item.coverImage}
                            alt={item.title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-navy uppercase font-mono">
                          {item.category}
                        </span>
                        <span>{item.publishedAt}</span>
                      </div>
                      <h2 className="font-serif text-xl font-bold text-navy">{item.title}</h2>
                      {item.summary ? (
                        <p className="text-sm text-slate-600 leading-relaxed">{item.summary}</p>
                      ) : item.content ? (
                        <div className="text-sm text-slate-600 line-clamp-4">
                          <SafeMarkdown content={item.content} />
                        </div>
                      ) : null}
                      {item.source && (
                        <p className="text-xs text-slate-500 font-mono">Source: {item.source}</p>
                      )}
                    </div>

                    {item.externalUrl && (
                      <a
                        href={item.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy hover:text-gold-dark pt-2 border-t border-slate-200/80"
                      >
                        <span>Read Official Release</span>
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <div className="p-12 sm:p-16 rounded-xl bg-slate-50 border border-slate-200 text-center max-w-2xl mx-auto space-y-4 shadow-sm">
                <div className="w-14 h-14 rounded-full bg-navy/5 border border-navy/10 flex items-center justify-center text-navy mx-auto">
                  <Newspaper className="w-7 h-7 text-gold-dark" aria-hidden="true" />
                </div>
                <h2 className="font-serif text-2xl font-bold text-navy">
                  Company News &amp; Announcements Coming Soon
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Official firm announcements and organizational updates will be published here. For press or corporate inquiries, contact{' '}
                  <a
                    href={companyConfig.emailHref}
                    className="text-navy font-semibold underline font-mono break-all"
                  >
                    {companyConfig.email}
                  </a>
                  .
                </p>
              </div>
            )}
          </div>
        </section>

        <FinalCta />
      </main>

      <Footer />
    </div>
  );
}
