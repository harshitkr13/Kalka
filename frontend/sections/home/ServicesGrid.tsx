import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SectionHeader } from '@/components/editorial/SectionHeader';
import { ServiceCard } from '@/components/cards/ServiceCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { CmsUnavailableState } from '@/components/ui/CmsUnavailableState';
import { Button } from '@/components/ui/Button';
import {
  getPublicServicesState,
  PublicCollectionResult,
  PublicServiceItem,
} from '@/lib/api/publicContent';

export interface ServicesGridProps {
  servicesResult?: PublicCollectionResult<PublicServiceItem>;
}

export const ServicesGrid: React.FC<ServicesGridProps> = async ({ servicesResult }) => {
  const result = servicesResult ?? (await getPublicServicesState());
  const services = result.status === 'ok' ? result.data : [];

  // Prioritize featured services while preserving backend sort order, capped at 6 cards
  const prioritized = [
    ...services.filter((s) => s.featured),
    ...services.filter((s) => !s.featured),
  ];
  const featuredServices = prioritized.slice(0, 6);

  return (
    <section className="py-14 sm:py-20 lg:py-24 bg-slate-50/50 border-b border-slate-200">
      <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8">
        <SectionHeader
          overline="Our Advisory Practices"
          title="Engineered for Impact Across Every High-Stakes Channel"
          description="Comprehensive strategic communication and reputation counsel designed to position market leaders at the forefront of their industries."
        />

        {result.status === 'unavailable' ? (
          <CmsUnavailableState
            title="Advisory Practices Temporarily Unavailable"
            description="Published advisory practices could not be loaded right now. Please visit the Services directory or contact our team directly."
          />
        ) : featuredServices.length === 0 ? (
          <EmptyState
            title="Advisory Practices Coming Soon"
            description="Published strategic communication practices will appear here once released."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
            {featuredServices.map((service) => (
              <ServiceCard
                key={service.slug}
                title={service.name}
                category={service.category}
                description={service.shortDescription}
                capabilities={service.capabilities.slice(0, 3)}
                badge={service.badge}
                href={`/services/${service.slug}`}
                className="h-full"
              />
            ))}
          </div>
        )}

        <div className="mt-14 text-center">
          <Link href="/services">
            <Button variant="outline" size="lg" rightIcon={<ArrowRight className="w-4 h-4" />}>
              {services.length > 0
                ? `Explore All ${services.length} Core Practices`
                : 'Explore All Advisory Practices'}
            </Button>
          </Link>
        </div>
      </div>
    </section>
  );
};
