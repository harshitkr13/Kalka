import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { Badge } from '@/components/ui/Badge';
import { CmsUnavailableState } from '@/components/ui/CmsUnavailableState';
import { SafeMarkdown } from '@/components/editorial/SafeMarkdown';
import { FinalCta } from '@/sections/home/FinalCta';
import { getPublicInsightBySlugState } from '@/lib/api/publicContent';
import { Calendar, Clock, User, Quote, ArrowLeft } from 'lucide-react';
import { ArticleJsonLd } from '@/components/seo/JsonLd';
import { resolveSiteUrl } from '@/lib/config/site';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const lookup = await getPublicInsightBySlugState(slug);

  if (lookup.status === 'not_found') {
    return { title: 'Article Not Found | Kalka Co.' };
  }
  if (lookup.status === 'unavailable') {
    return { title: 'Article Temporarily Unavailable | Kalka Co.' };
  }

  const insight = lookup.data;
  const canonicalUrl = `/insights/${slug}`;
  const title = insight.seoTitle || `${insight.title} | Kalka Co. Insights`;
  const description = insight.seoDescription || insight.summary;
  const ogImage = insight.coverImage || '/assets/social/og-default.jpg';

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
      images: [ogImage],
      type: 'article',
      publishedTime: insight.publishedAtIso,
      authors: [insight.author],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  };
}

export default async function InsightDetailPage({ params }: Props) {
  const { slug } = await params;
  const lookup = await getPublicInsightBySlugState(slug);

  if (lookup.status === 'not_found') {
    notFound();
  }

  if (lookup.status === 'unavailable') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between">
        <Navbar />
        <main id="main-content" className="flex-1 flex items-center justify-center py-20 px-4">
          <CmsUnavailableState
            title="Article Temporarily Unavailable"
            description="We are unable to retrieve this insight right now. Please refresh in a moment or return to the insights archive."
            backHref="/insights"
            backLabel="Return to All Insights"
          />
        </main>
        <Footer />
      </div>
    );
  }

  const insight = lookup.data;
  const isExternalCover = Boolean(
    insight.coverImage &&
      (insight.coverImage.startsWith('http://') || insight.coverImage.startsWith('https://'))
  );

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col justify-between">
      <Navbar />
      <ArticleJsonLd
        title={insight.title}
        description={insight.summary}
        datePublished={insight.publishedAtIso}
        url={resolveSiteUrl(`/insights/${slug}`)}
        authorName={insight.author}
        imageUrl={insight.coverImage}
      />

      <main id="main-content" className="flex-1">
        {/* Article Header */}
        <section className="bg-navy-deep text-white pt-10 pb-12 sm:pt-12 sm:pb-14 lg:pt-14 lg:pb-16 border-b border-navy-border text-left relative overflow-hidden">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <Breadcrumbs
              items={[
                { label: 'Insights', href: '/insights' },
                { label: insight.category },
              ]}
              className="mb-5 [&_a]:text-slate-400 [&_span]:text-gold"
            />

            <div>
              <Badge variant="gold">{insight.category}</Badge>
            </div>

            <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.15]">
              {insight.title}
            </h1>

            {(insight.subtitle || insight.summary) && (
              <p className="text-base sm:text-lg lg:text-xl text-slate-300 leading-relaxed font-light">
                {insight.subtitle || insight.summary}
              </p>
            )}

            {/* Metadata Bar */}
            <div className="flex flex-wrap items-center gap-6 pt-4 border-t border-navy-border/60 text-xs text-slate-400">
              <span className="flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-gold" />
                {insight.author} ({insight.authorRole})
              </span>
              <span className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-gold" />
                {insight.publishedDate}
              </span>
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-gold" />
                {insight.readTime}
              </span>
            </div>

            {insight.coverImage && (
              <div className="relative w-full h-64 sm:h-96 rounded-xl overflow-hidden mt-6 border border-white/10 shadow-2xl">
                <Image
                  src={insight.coverImage}
                  alt={insight.title}
                  fill
                  unoptimized={isExternalCover}
                  className="object-cover"
                  priority
                  sizes="(max-width: 1024px) 100vw, 896px"
                />
              </div>
            )}
          </div>
        </section>

        {/* Article Body (Zero-unsafe-HTML Markdown Rendering) */}
        <article className="py-12 sm:py-16 lg:py-20 bg-white border-b border-slate-200 text-left">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            {insight.pullQuote && (
              <div className="p-8 border-l-4 border-gold bg-slate-50 rounded-r space-y-3">
                <Quote className="w-6 h-6 text-gold-dark" aria-hidden="true" />
                <p className="font-serif text-xl sm:text-2xl text-navy italic leading-snug">
                  &ldquo;{insight.pullQuote}&rdquo;
                </p>
              </div>
            )}

            {insight.markdownContent ? (
              <SafeMarkdown content={insight.markdownContent} />
            ) : (
              <div className="space-y-10">
                {insight.content.map((sec, idx) => (
                  <div key={idx} className="space-y-4">
                    <h2 className="font-serif text-2xl font-semibold text-navy">
                      {sec.heading}
                    </h2>
                    {sec.paragraphs.map((p, pIdx) => (
                      <p
                        key={pIdx}
                        className="text-base sm:text-lg text-slate-700 leading-relaxed font-light"
                      >
                        {p}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {/* Tags & Return */}
            <div className="pt-8 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap gap-2">
                {insight.tags.map((tag) => (
                  <span
                    key={tag}
                    className="text-xs px-2.5 py-1 rounded bg-slate-100 text-slate-600 font-medium"
                  >
                    #{tag}
                  </span>
                ))}
              </div>

              <Link
                href="/insights"
                className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-navy hover:text-gold-dark transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Return to All Insights</span>
              </Link>
            </div>
          </div>
        </article>

        <FinalCta />
      </main>

      <Footer />
    </div>
  );
}
