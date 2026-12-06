'use client';

import React, { useMemo, useState } from 'react';
import { BlogCard } from '@/components/cards/BlogCard';
import { Search } from '@/components/editorial/Search';
import { FilterBar } from '@/components/editorial/FilterBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { CmsUnavailableState } from '@/components/ui/CmsUnavailableState';
import {
  computePublishedCategoryCounts,
  PublicInsightItem,
} from '@/lib/api/publicContent';

export type PublicInsightSummary = Pick<
  PublicInsightItem,
  'slug' | 'title' | 'subtitle' | 'category' | 'publishedDate' | 'readTime' | 'summary' | 'coverImage' | 'tags'
>;

interface InsightsExplorerProps {
  initialArticles: PublicInsightSummary[];
  categoryOptions?: Array<{ id: string; label: string; count: number }>;
  unavailable?: boolean;
}

export const InsightsExplorer: React.FC<InsightsExplorerProps> = ({
  initialArticles,
  categoryOptions,
  unavailable = false,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');

  const categories = useMemo(
    () => categoryOptions ?? computePublishedCategoryCounts(initialArticles),
    [categoryOptions, initialArticles]
  );

  const filteredInsights = useMemo(() => {
    const query = search.trim().toLowerCase();
    return initialArticles.filter((item) => {
      const matchesCategory = selectedCategory === 'all' || item.category === selectedCategory;
      const matchesSearch =
        !query ||
        item.title.toLowerCase().includes(query) ||
        item.subtitle.toLowerCase().includes(query) ||
        item.summary.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query) ||
        item.tags.some((t) => t.toLowerCase().includes(query));
      return matchesCategory && matchesSearch;
    });
  }, [initialArticles, search, selectedCategory]);

  if (unavailable) {
    return (
      <CmsUnavailableState
        title="Strategic Insights Temporarily Unavailable"
        description="We are unable to retrieve published insights right now. Please refresh in a moment or reach out to our advisory desk."
      />
    );
  }

  if (initialArticles.length === 0) {
    return (
      <EmptyState
        title="Strategic Insights Coming Soon"
        description="Published analytical essays, policy briefs, and media architecture perspectives will appear here once released."
      />
    );
  }

  return (
    <div className="space-y-10">
      {/* Search and Dynamic Published Category Filters */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <Search
          value={search}
          onChange={setSearch}
          placeholder="Search analytical essays, op-eds..."
        />
        <FilterBar
          options={categories}
          selectedId={selectedCategory}
          onSelect={setSelectedCategory}
        />
      </div>

      {/* Screen-reader status & count announcement */}
      <p className="sr-only" aria-live="polite">
        Showing {filteredInsights.length} of {initialArticles.length} published strategic insights
      </p>

      {/* Article Grid */}
      {filteredInsights.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {filteredInsights.map((item) => (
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
      ) : (
        <EmptyState
          title="No Insights Match Your Filter"
          description="Try refining your search keyword or clearing the selected category."
          action={
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedCategory('all');
              }}
              className="text-xs font-semibold text-gold-dark hover:underline uppercase tracking-wider"
            >
              Reset Filters
            </button>
          }
        />
      )}
    </div>
  );
};
