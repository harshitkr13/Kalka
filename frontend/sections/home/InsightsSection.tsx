import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SectionHeader } from '@/components/editorial/SectionHeader';
import { BlogCard } from '@/components/cards/BlogCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { CmsUnavailableState } from '@/components/ui/CmsUnavailableState';
import { Button } from '@/components/ui/Button';
import {
  getPublicInsightsState,
  PublicCollectionResult,
  PublicInsightItem,
} from '@/lib/api/publicContent';

export interface InsightsSectionProps {
  insightsResult?: PublicCollectionResult<PublicInsightItem>;
}

export const InsightsSection: React.FC<InsightsSectionProps> = async ({ insightsResult }) => {
  const result = insightsResult ?? (await getPublicInsightsState({ limit: 12 }));
  const articles = result.status === 'ok' ? result.data : [];

  // Show up to 3 most recent published perspectives (featured first when present)
  const prioritized = [
    ...articles.filter((a) => a.featured),
    ...articles.filter((a) => !a.featured),
  ];
  const recentInsights = prioritized.slice(0, 3);

  return (
    <section className="py-14 sm:py-20 lg:py-24 bg-slate-50/50 border-b border-slate-200">
      <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8">
        <SectionHeader
          overline="Intelligence & Perspectives"
          title="Thought Leadership on the Frontiers of Corporate Media"
          description="Analytical essays and strategic frameworks authored by Kalka Co. advisory directors on reputation, policy, and media architecture."
        />

        {result.status === 'unavailable' ? (
          <CmsUnavailableState
            title="Strategic Insights Temporarily Unavailable"
            description="Published editorial perspectives could not be loaded right now. Please explore our Insights section shortly."
          />
        ) : recentInsights.length === 0 ? (
          <EmptyState
            title="Strategic Insights Coming Soon"
            description="Analytical essays and strategic communications briefs will appear here once published."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {recentInsights.map((item) => (
              <BlogCard
                key={item.slug}
                title={item.title}
                subtitle={item.subtitle || item.summary}
                category={item.category}
                datePlaceholder={item.publishedDate}
                readTime={item.readTime}
                imageUrl={item.coverImage}
                href={`/insights/${item.slug}`}
              />
            ))}
          </div>
        )}

        <div className="mt-14 text-center">
          <Link href="/insights">
            <Button variant="outline" size="lg" rightIcon={<ArrowRight className="w-4 h-4" />}>
              Explore All Strategic Insights
            </Button>
          </Link>
        </div>
      </div>
    </section>
  );
};
