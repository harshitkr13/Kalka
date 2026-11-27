import type { MetadataRoute } from 'next';
import {
  getPublicServicesState,
  getPublicIndustriesState,
  getPublicCaseStudiesState,
  getPublicInsightsState,
  getPublicCareersState,
} from '@/lib/api/publicContent';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://kalka.co').replace(/\/+$/, '');
  const now = new Date();

  // Core static public indexable routes
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/about`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/services`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/industries`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/case-studies`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${baseUrl}/clients`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    {
      url: `${baseUrl}/insights`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${baseUrl}/news`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/media-mentions`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/media-gallery`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/awards`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/team`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/careers`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/privacy-policy`,
      lastModified: now,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${baseUrl}/terms`,
      lastModified: now,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${baseUrl}/cookie-policy`,
      lastModified: now,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
  ];

  try {
    const [servicesRes, industriesRes, caseStudiesRes, insightsRes, careersRes] = await Promise.all([
      getPublicServicesState(),
      getPublicIndustriesState(),
      getPublicCaseStudiesState(),
      getPublicInsightsState(),
      getPublicCareersState(),
    ]);

    const unavailableCollections = [
      servicesRes.status === 'unavailable' ? 'services' : null,
      industriesRes.status === 'unavailable' ? 'industries' : null,
      caseStudiesRes.status === 'unavailable' ? 'case-studies' : null,
      insightsRes.status === 'unavailable' ? 'insights' : null,
      careersRes.status === 'unavailable' ? 'careers' : null,
    ].filter((v): v is string => v !== null);

    if (unavailableCollections.length > 0) {
      // Sanitized operational reporting so partial dynamic sitemap coverage is observable
      // eslint-disable-next-line no-console
      console.warn(
        `[sitemap] Incomplete dynamic CMS sitemap coverage; unavailable collections: ${unavailableCollections.join(', ')}`
      );
    }

    const services = servicesRes.status === 'ok' ? servicesRes.data : [];
    const industries = industriesRes.status === 'ok' ? industriesRes.data : [];
    const caseStudies = caseStudiesRes.status === 'ok' ? caseStudiesRes.data : [];
    const insights = insightsRes.status === 'ok' ? insightsRes.data : [];
    const careers = careersRes.status === 'ok' ? careersRes.data : [];

    const toDate = (iso?: string) => {
      if (!iso) return now;
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? now : d;
    };

    const dynamicEntries: MetadataRoute.Sitemap = [
      ...services.map((s) => ({
        url: `${baseUrl}/services/${s.slug}`,
        lastModified: toDate(s.updatedAtIso),
        changeFrequency: 'monthly' as const,
        priority: 0.8,
      })),
      ...industries.map((i) => ({
        url: `${baseUrl}/industries/${i.slug}`,
        lastModified: toDate(i.updatedAtIso),
        changeFrequency: 'monthly' as const,
        priority: 0.8,
      })),
      ...caseStudies.map((c) => ({
        url: `${baseUrl}/case-studies/${c.slug}`,
        lastModified: now,
        changeFrequency: 'monthly' as const,
        priority: 0.7,
      })),
      ...insights.map((b) => ({
        url: `${baseUrl}/insights/${b.slug}`,
        lastModified: toDate(b.updatedAtIso || b.publishedAtIso),
        changeFrequency: 'monthly' as const,
        priority: 0.7,
      })),
      ...careers.map((j) => ({
        url: `${baseUrl}/careers/${j.slug}`,
        lastModified: now,
        changeFrequency: 'weekly' as const,
        priority: 0.6,
      })),
    ];

    const seen = new Set<string>(staticRoutes.map((r) => r.url));
    const uniqueDynamic: MetadataRoute.Sitemap = [];
    for (const entry of dynamicEntries) {
      if (!seen.has(entry.url)) {
        seen.add(entry.url);
        uniqueDynamic.push(entry);
      }
    }

    return [...staticRoutes, ...uniqueDynamic];
  } catch {
    return staticRoutes;
  }
}
