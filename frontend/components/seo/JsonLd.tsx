import React from 'react';
import { companyConfig } from '@/lib/config/company';
import type { PublicSettingsData } from '@/lib/api/publicContent';

/**
 * Serializes JSON-LD data safely for embedding inside `<script type="application/ld+json">`,
 * neutralizing HTML script breakout vectors like `</script>`.
 */
export function serializeSafeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Verified Organization and ProfessionalService Structured Data
 */
export function OrganizationJsonLd(props: { settings?: PublicSettingsData | null }) {
  const settings = props.settings;
  const siteName = settings?.siteName || companyConfig.name;
  const tagline = settings?.siteTagline || companyConfig.tagline;
  const email = settings?.contactEmail || companyConfig.email;
  const rawPhones = settings?.contactPhone
    ? settings.contactPhone
        .split('/')
        .map((p) => p.trim())
        .filter(Boolean)
    : companyConfig.phones.map((p) => `+91-${p.raw.slice(0, 5)}-${p.raw.slice(5)}`);

  const ogImage = settings?.seoDefaults?.ogImage
    ? settings.seoDefaults.ogImage.startsWith('http')
      ? settings.seoDefaults.ogImage
      : `https://kalka.co${settings.seoDefaults.ogImage}`
    : 'https://kalka.co/assets/social/og-default.jpg';

  const sameAs = settings?.socialLinks
    ? Object.values(settings.socialLinks).filter(
        (val): val is string => typeof val === 'string' && /^https:\/\//i.test(val)
      )
    : [];

  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'ProfessionalService',
    '@id': 'https://kalka.co/#organization',
    name: siteName,
    legalName: siteName,
    url: 'https://kalka.co',
    logo: 'https://kalka.co/assets/brand/kalka-co-logo.svg',
    image: ogImage,
    description:
      settings?.siteDescription ||
      'Strategic communications and public relations consultancy helping businesses, brands, organizations, and industry leaders build visibility, strengthen reputation, and create lasting impact.',
    email,
    telephone: rawPhones,
    address: {
      '@type': 'PostalAddress',
      addressLocality: companyConfig.location.city,
      addressRegion: companyConfig.location.region,
      postalCode: companyConfig.location.postalCode,
      addressCountry: companyConfig.location.country,
    },
    areaServed: [
      {
        '@type': 'Country',
        name: 'India',
      },
      {
        '@type': 'AdministrativeArea',
        name: 'Delhi NCR',
      },
    ],
    priceRange: '$$$$',
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: [
          'Monday',
          'Tuesday',
          'Wednesday',
          'Thursday',
          'Friday',
        ],
        opens: companyConfig.schemaHours.opens,
        closes: companyConfig.schemaHours.closes,
      },
    ],
  };

  if (sameAs.length > 0) {
    schema.sameAs = sameAs;
  }

  const websiteSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': 'https://kalka.co/#website',
    url: 'https://kalka.co',
    name: siteName,
    description: tagline,
    publisher: {
      '@id': 'https://kalka.co/#organization',
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(schema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(websiteSchema) }}
      />
    </>
  );
}

/**
 * Article / BlogPosting Structured Data
 */
export function ArticleJsonLd({
  title,
  description,
  datePublished,
  url,
  authorName = 'Editorial Advisory Desk',
  imageUrl,
}: {
  title: string;
  description: string;
  datePublished?: string;
  url: string;
  authorName?: string;
  imageUrl?: string;
}) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: title,
    description,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': url,
    },
    datePublished: datePublished || new Date().toISOString(),
    author: {
      '@type': 'Person',
      name: authorName,
    },
    publisher: {
      '@type': 'Organization',
      name: 'Kalka Co. Media Consultancy',
      logo: {
        '@type': 'ImageObject',
        url: 'https://kalka.co/assets/brand/kalka-co-logo.svg',
      },
    },
    image: imageUrl || 'https://kalka.co/assets/social/og-default.jpg',
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(schema) }}
    />
  );
}

/**
 * JobPosting Structured Data for real published roles
 */
export function JobPostingJsonLd({
  title,
  description,
  datePosted,
  employmentType = 'FULL_TIME',
  location = 'Faridabad / Delhi NCR, India',
}: {
  title: string;
  description: string;
  datePosted?: string;
  employmentType?: string;
  location?: string;
}) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title,
    description,
    datePosted: datePosted || new Date().toISOString(),
    employmentType,
    hiringOrganization: {
      '@type': 'Organization',
      name: 'Kalka Co. Media Consultancy',
      sameAs: 'https://kalka.co',
      logo: 'https://kalka.co/assets/brand/kalka-co-logo.svg',
    },
    jobLocation: {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: location,
        addressCountry: 'IN',
      },
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(schema) }}
    />
  );
}

/**
 * BreadcrumbList Structured Data
 */
export function BreadcrumbJsonLd({
  items,
}: {
  items: { name: string; url: string }[];
}) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(schema) }}
    />
  );
}
