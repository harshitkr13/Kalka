/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetPublicSettingsForLayout,
  mockGetPublicServicesState,
  mockGetPublicIndustriesState,
  mockGetPublicCaseStudiesState,
  mockGetPublicInsightsState,
  mockGetPublicCareersState,
  mockGetPublicServiceBySlugState,
} = vi.hoisted(() => ({
  mockGetPublicSettingsForLayout: vi.fn(),
  mockGetPublicServicesState: vi.fn(),
  mockGetPublicIndustriesState: vi.fn(),
  mockGetPublicCaseStudiesState: vi.fn(),
  mockGetPublicInsightsState: vi.fn(),
  mockGetPublicCareersState: vi.fn(),
  mockGetPublicServiceBySlugState: vi.fn(),
}));

vi.mock('next/font/google', () => ({
  Inter: () => ({ variable: '--font-inter' }),
  Outfit: () => ({ variable: '--font-outfit' }),
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

vi.mock('@/components/layout/Navbar', () => ({
  Navbar: () => <nav data-testid="mock-navbar" />,
}));

vi.mock('@/components/layout/Footer', () => ({
  Footer: () => <footer data-testid="mock-footer" />,
}));

vi.mock('@/sections/home/FinalCta', () => ({
  FinalCta: () => <section data-testid="mock-final-cta" />,
}));

vi.mock('@/lib/api/publicContent', () => ({
  getPublicSettingsForLayout: mockGetPublicSettingsForLayout,
  getPublicServicesState: mockGetPublicServicesState,
  getPublicIndustriesState: mockGetPublicIndustriesState,
  getPublicCaseStudiesState: mockGetPublicCaseStudiesState,
  getPublicInsightsState: mockGetPublicInsightsState,
  getPublicCareersState: mockGetPublicCareersState,
  getPublicServiceBySlugState: mockGetPublicServiceBySlugState,
}));

import {
  DEFAULT_SITE_URL,
  SiteConfigurationError,
  getSiteUrl,
  isSearchIndexingEnabled,
  normalizeSiteUrl,
  resolveSiteUrl,
} from '@/lib/config/site';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { generateMetadata as generateRootMetadata } from '@/app/layout';
import ServiceDetailPage, {
  generateMetadata as generateServiceMetadata,
} from '@/app/services/[slug]/page';
import { ArticleJsonLd, JobPostingJsonLd, OrganizationJsonLd } from '@/components/seo/JsonLd';

describe('Domain-Independent SEO & Methodology Grid Configuration', () => {
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const originalAllowIndexing = process.env.NEXT_PUBLIC_ALLOW_INDEXING;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.NEXT_PUBLIC_ALLOW_INDEXING;

    mockGetPublicSettingsForLayout.mockResolvedValue({ status: 'unavailable' });
    mockGetPublicServicesState.mockResolvedValue({
      status: 'ok',
      data: [{ slug: 'public-relations', updatedAt: '2026-12-01T00:00:00.000Z' }],
    });
    mockGetPublicIndustriesState.mockResolvedValue({ status: 'ok', data: [] });
    mockGetPublicCaseStudiesState.mockResolvedValue({ status: 'ok', data: [] });
    mockGetPublicInsightsState.mockResolvedValue({ status: 'ok', data: [] });
    mockGetPublicCareersState.mockResolvedValue({ status: 'ok', data: [] });
  });

  afterEach(() => {
    if (originalSiteUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    }

    if (originalAllowIndexing === undefined) {
      delete process.env.NEXT_PUBLIC_ALLOW_INDEXING;
    } else {
      process.env.NEXT_PUBLIC_ALLOW_INDEXING = originalAllowIndexing;
    }

    vi.clearAllMocks();
  });

  it('uses https://kalka-co.netlify.app by default and normalizes custom NEXT_PUBLIC_SITE_URL origins', () => {
    expect(getSiteUrl()).toBe(DEFAULT_SITE_URL);
    expect(resolveSiteUrl('/about')).toBe('https://kalka-co.netlify.app/about');

    process.env.NEXT_PUBLIC_SITE_URL = 'https://kalka.co/';
    expect(getSiteUrl()).toBe('https://kalka.co');
    expect(resolveSiteUrl('services/media-relations')).toBe(
      'https://kalka.co/services/media-relations'
    );
  });

  it('rejects invalid, wildcard, credentialed, path-bearing, or insecure non-local site URLs', () => {
    expect(() => normalizeSiteUrl('*')).toThrow(SiteConfigurationError);
    expect(() => normalizeSiteUrl('null')).toThrow(SiteConfigurationError);
    expect(() => normalizeSiteUrl('https://kalka.co/about')).toThrow(SiteConfigurationError);
    expect(() => normalizeSiteUrl('https://user:pass@kalka.co')).toThrow(SiteConfigurationError);
    expect(() => normalizeSiteUrl('http://kalka.co')).toThrow(SiteConfigurationError);
    expect(normalizeSiteUrl('http://localhost:3000/')).toBe('http://localhost:3000');
  });

  it('fails closed against search indexing on staging and localhost until explicitly enabled for production', async () => {
    expect(isSearchIndexingEnabled()).toBe(false);

    const stagingRobots = robots();
    expect(stagingRobots.rules).toEqual([{ userAgent: '*', disallow: '/' }]);
    expect(stagingRobots.sitemap).toBe('https://kalka-co.netlify.app/sitemap.xml');
    expect(stagingRobots.host).toBeUndefined();

    const stagingMetadata = await generateRootMetadata();
    expect(stagingMetadata.metadataBase?.toString()).toBe('https://kalka-co.netlify.app/');
    expect(stagingMetadata.openGraph?.url).toBe('https://kalka-co.netlify.app');
    expect(stagingMetadata.robots).toMatchObject({ index: false, follow: false, nocache: true });

    process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost:3000';
    process.env.NEXT_PUBLIC_ALLOW_INDEXING = 'true';
    expect(isSearchIndexingEnabled()).toBe(false);

    process.env.NEXT_PUBLIC_SITE_URL = 'https://kalka.co';
    process.env.NEXT_PUBLIC_ALLOW_INDEXING = 'true';
    expect(isSearchIndexingEnabled()).toBe(true);

    const launchRobots = robots();
    expect(launchRobots.rules).toEqual([
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin/', '/admin', '/api/', '/api', '/_next/'],
      },
    ]);
    expect(launchRobots.sitemap).toBe('https://kalka.co/sitemap.xml');
    expect(launchRobots.host).toBe('https://kalka.co');

    const launchMetadata = await generateRootMetadata();
    expect(launchMetadata.metadataBase?.toString()).toBe('https://kalka.co/');
    expect(launchMetadata.robots).toMatchObject({ index: true, follow: true });
  });

  it('does not leave a conflicting static public/robots.txt file', () => {
    const staticRobotsPath = path.resolve(process.cwd(), 'public', 'robots.txt');
    expect(fs.existsSync(staticRobotsPath)).toBe(false);
  });

  it('generates sitemap and JSON-LD structured data strictly from NEXT_PUBLIC_SITE_URL without kalka.co fallbacks', async () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://kalka-co.netlify.app';

    const entries = await sitemap();
    expect(entries.length).toBeGreaterThan(5);
    expect(entries.every((entry) => entry.url.startsWith('https://kalka-co.netlify.app'))).toBe(true);
    expect(entries.some((entry) => entry.url.includes('https://kalka.co/'))).toBe(false);
    expect(entries.some((entry) => entry.url === 'https://kalka-co.netlify.app/services/public-relations')).toBe(true);

    const { container } = render(
      <>
        <OrganizationJsonLd settings={null} />
        <ArticleJsonLd
          title="Media Readiness"
          description="Briefing"
          url={resolveSiteUrl('/insights/media-readiness')}
          datePublished="2026-06-01T00:00:00.000Z"
        />
        <JobPostingJsonLd title="Senior Account Manager" description="Communications role" />
      </>
    );

    const scripts = Array.from(container.querySelectorAll('script[type="application/ld+json"]'));
    expect(scripts).toHaveLength(4);
    const parsedSchemas = scripts.map((node) => JSON.parse(node.textContent || '{}'));

    expect(parsedSchemas[0].url).toBe('https://kalka-co.netlify.app');
    expect(parsedSchemas[0].logo).toBe('https://kalka-co.netlify.app/assets/brand/kalka-co-logo.svg');
    expect(parsedSchemas[1].url).toBe('https://kalka-co.netlify.app');
    expect(parsedSchemas[2].mainEntityOfPage['@id']).toBe(
      'https://kalka-co.netlify.app/insights/media-readiness'
    );
    expect(parsedSchemas[2].publisher.logo.url).toBe(
      'https://kalka-co.netlify.app/assets/brand/kalka-co-logo.svg'
    );
    expect(parsedSchemas[3].hiringOrganization.sameAs).toBe('https://kalka-co.netlify.app');
  });

  it('renders 3-column desktop methodology grid when a service has 3 steps and 4-column grid when 4 steps', async () => {
    const baseService = {
      id: 'svc-1',
      name: 'Crisis Communications',
      slug: 'crisis-communications',
      category: 'Advisory',
      tagline: 'Disciplined executive crisis response.',
      badge: 'Core Practice',
      shortDescription: 'Rapid executive response.',
      fullDescription: 'Structured stakeholder and media response framework.',
      capabilities: ['Crisis playbook', 'Press monitoring'],
      relatedIndustries: [],
      heroImage: '/assets/work/crisis-communication.webp',
      seoTitle: 'Crisis Communications | Kalka Co.',
      seoDescription: 'Rapid crisis communications.',
      featured: true,
      order: 1,
      status: 'published',
    };

    mockGetPublicServiceBySlugState.mockResolvedValueOnce({
      status: 'found',
      data: {
        ...baseService,
        process: [
          { step: '01', title: 'Rapid Triage', description: 'Immediate risk containment.' },
          { step: '02', title: 'Holding Strategy', description: 'Verified media response.' },
          { step: '03', title: 'Recovery Plan', description: 'Long-term trust restoration.' },
        ],
      },
    });

    const threeStepMetadata = await generateServiceMetadata({
      params: Promise.resolve({ slug: 'crisis-communications' }),
    });
    expect(threeStepMetadata.openGraph?.url).toBe(
      'https://kalka-co.netlify.app/services/crisis-communications'
    );

    mockGetPublicServiceBySlugState.mockResolvedValueOnce({
      status: 'found',
      data: {
        ...baseService,
        process: [
          { step: '01', title: 'Rapid Triage', description: 'Immediate risk containment.' },
          { step: '02', title: 'Holding Strategy', description: 'Verified media response.' },
          { step: '03', title: 'Recovery Plan', description: 'Long-term trust restoration.' },
        ],
      },
    });

    const threeStepTree = await ServiceDetailPage({
      params: Promise.resolve({ slug: 'crisis-communications' }),
    });
    const { unmount } = render(threeStepTree);
    const firstStepHeading = screen.getByText('Rapid Triage');
    const threeStepGrid = firstStepHeading.closest('div')?.parentElement;
    expect(threeStepGrid).toHaveClass('lg:grid-cols-3');
    expect(threeStepGrid).not.toHaveClass('lg:grid-cols-4');
    unmount();

    mockGetPublicServiceBySlugState.mockResolvedValueOnce({
      status: 'found',
      data: {
        ...baseService,
        process: [
          { step: '01', title: 'Audit', description: 'Baseline review.' },
          { step: '02', title: 'Architecture', description: 'Messaging framework.' },
          { step: '03', title: 'Deployment', description: 'Outreach execution.' },
          { step: '04', title: 'Measurement', description: 'Share-of-voice tracking.' },
        ],
      },
    });

    const fourStepTree = await ServiceDetailPage({
      params: Promise.resolve({ slug: 'crisis-communications' }),
    });
    render(fourStepTree);
    const fourStepGrid = screen.getByText('Audit').closest('div')?.parentElement;
    expect(fourStepGrid).toHaveClass('lg:grid-cols-4');
  });
});
