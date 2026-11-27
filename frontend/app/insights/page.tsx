import type { Metadata } from 'next';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { InsightsExplorer } from '@/components/editorial/InsightsExplorer';
import {
  computePublishedCategoryCounts,
  getPublicInsightsState,
} from '@/lib/api/publicContent';
import { FinalCta } from '@/sections/home/FinalCta';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Insights & Perspectives | Kalka Co. Media Consultancy',
  description:
    'Analytical essays, crisis communications frameworks, and strategic perspectives authored by Kalka Co. advisory directors.',
  alternates: {
    canonical: '/insights',
  },
  openGraph: {
    title: 'Insights & Perspectives | Kalka Co. Media Consultancy',
    description:
      'Analytical essays, crisis communications frameworks, and strategic perspectives authored by Kalka Co. advisory directors.',
    url: 'https://kalka.co/insights',
    siteName: 'Kalka Co. Media Consultancy',
    type: 'website',
    images: ['/assets/social/og-default.jpg'],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Insights & Perspectives | Kalka Co. Media Consultancy',
    description:
      'Analytical essays, crisis communications frameworks, and strategic perspectives authored by Kalka Co. advisory directors.',
    images: ['/assets/social/og-default.jpg'],
  },
};

export default async function InsightsPage() {
  const result = await getPublicInsightsState();
  const articleSummaries =
    result.status === 'ok'
      ? result.data.map((article) => ({
          slug: article.slug,
          title: article.title,
          subtitle: article.subtitle,
          category: article.category,
          publishedDate: article.publishedDate,
          readTime: article.readTime,
          summary: article.summary,
          coverImage: article.coverImage,
          tags: article.tags,
        }))
      : [];
  const categories =
    result.status === 'ok' ? computePublishedCategoryCounts(articleSummaries) : [];

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col justify-between">
      <Navbar />

      <main id="main-content" className="flex-1">
        <section className="bg-navy-deep text-white pt-10 pb-12 sm:pt-12 sm:pb-14 lg:pt-14 lg:pb-16 border-b border-navy-border text-left relative overflow-hidden">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <span className="text-xs font-semibold tracking-wider uppercase text-gold py-1 px-3 rounded-full bg-gold/10 border border-gold/25 inline-block font-mono">
              Intellectual Perspectives
            </span>
            <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white max-w-4xl leading-[1.15]">
              Strategic Intelligence on the Frontiers of Corporate Media
            </h1>
            <p className="text-base sm:text-lg lg:text-xl text-slate-300 max-w-3xl leading-relaxed font-light">
              Executive essays, macroeconomic media trends, and reputation defense frameworks authored by Kalka Co. practice directors.
            </p>
          </div>
        </section>

        <section className="py-12 sm:py-16 lg:py-20 bg-slate-50/50 border-b border-slate-200 text-left">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8">
            <InsightsExplorer
              initialArticles={articleSummaries}
              categoryOptions={categories}
              unavailable={result.status === 'unavailable'}
            />
          </div>
        </section>

        <FinalCta />
      </main>

      <Footer />
    </div>
  );
}
