import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Metadata } from 'next';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { Badge } from '@/components/ui/Badge';
import { getPublicCareerBySlugState } from '@/lib/api/publicContent';
import { companyConfig } from '@/lib/config/company';
import {
  MapPin,
  Clock,
  CheckCircle2,
  ChevronRight,
  ArrowLeft,
  AlertTriangle,
} from 'lucide-react';
import { ApplicationForm } from './ApplicationForm';
import { JobPostingJsonLd } from '@/components/seo/JsonLd';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const lookup = await getPublicCareerBySlugState(slug);

  if (lookup.status === 'not_found') {
    return { title: 'Role Not Found | Kalka Co.' };
  }
  if (lookup.status === 'unavailable') {
    return { title: 'Career Opportunity Temporarily Unavailable | Kalka Co.' };
  }

  const role = lookup.role;
  const canonicalUrl = `/careers/${slug}`;
  return {
    title: `${role.title} | Careers | Kalka Co. Media Consultancy`,
    description: role.description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: `${role.title} | Careers | Kalka Co. Media Consultancy`,
      description: role.description,
      url: `https://kalka.co${canonicalUrl}`,
      images: ['/assets/social/og-default.jpg'],
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${role.title} | Careers | Kalka Co. Media Consultancy`,
      description: role.description,
      images: ['/assets/social/og-default.jpg'],
    },
  };
}

export default async function CareerDetailPage({ params }: Props) {
  const { slug } = await params;
  const lookup = await getPublicCareerBySlugState(slug);

  if (lookup.status === 'not_found') {
    notFound();
  }

  if (lookup.status === 'unavailable') {
    return (
      <div className="min-h-screen bg-slate-50 text-navy-deep flex flex-col justify-between">
        <Navbar />
        <main id="main-content" className="flex-1 flex items-center justify-center py-20 px-4">
          <div className="max-w-lg w-full bg-white p-8 rounded-xl border border-slate-200 shadow-sm text-center space-y-5">
            <div className="w-12 h-12 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="font-serif text-2xl font-bold text-navy">
              Recruitment Portal Temporarily Unavailable
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              We are unable to retrieve live opening details right now. Please refresh in a moment or reach our talent desk at{' '}
              <a href={companyConfig.emailHref} className="font-semibold text-navy underline">
                {companyConfig.email}
              </a>.
            </p>
            <div>
              <Link
                href="/careers"
                className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-navy hover:text-gold-ink"
              >
                <ArrowLeft className="w-4 h-4" />
                Return to Careers
              </Link>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const role = lookup.role;

  return (
    <div className="min-h-screen bg-slate-50 text-navy-deep flex flex-col justify-between">
      <Navbar />

      <main id="main-content" className="flex-1">
        <JobPostingJsonLd
          title={role.title}
          description={role.description}
          employmentType={role.employmentType}
          location={role.location}
        />
        {/* Header */}
        <section className="bg-navy pt-8 pb-12 sm:pt-10 sm:pb-14 lg:pt-12 lg:pb-16 text-white border-b border-navy-border relative overflow-hidden">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8">
            <Breadcrumbs
              items={[
                { label: 'Home', href: '/' },
                { label: 'Careers', href: '/careers' },
                { label: role.title },
              ]}
              className="mb-6 text-slate-400"
            />

            <div className="max-w-4xl space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <Badge variant="gold">{role.department}</Badge>
                <Badge variant="neutral" className="border-slate-500 text-slate-200">
                  {role.experience}
                </Badge>
                <span className="text-xs text-slate-300 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-gold" />
                  {role.location}
                </span>
                <span className="text-xs text-slate-300 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-gold" />
                  {role.employmentType}
                </span>
              </div>

              <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.15]">
                {role.title}
              </h1>

              <p className="text-slate-300 text-base sm:text-lg leading-relaxed max-w-3xl">
                {role.description}
              </p>
            </div>
          </div>
        </section>

        {/* Content + Application Form */}
        <section className="py-12 sm:py-16 lg:py-20">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
              {/* Left: Job Spec */}
              <div className="lg:col-span-7 space-y-12">
                {role.responsibilities.length > 0 && (
                  <div className="bg-white p-8 rounded border border-slate-200 shadow-sm space-y-6">
                    <h2 className="font-serif text-2xl font-bold text-navy border-b border-slate-100 pb-4">
                      Key Strategic Responsibilities
                    </h2>
                    <ul className="space-y-4">
                      {role.responsibilities.map((resp, idx) => (
                        <li key={idx} className="flex items-start gap-3 text-sm text-slate-700">
                          <CheckCircle2 className="w-5 h-5 text-gold flex-shrink-0 mt-0.5" />
                          <span className="leading-relaxed">{resp}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {role.requirements.length > 0 && (
                  <div className="bg-white p-8 rounded border border-slate-200 shadow-sm space-y-6">
                    <h2 className="font-serif text-2xl font-bold text-navy border-b border-slate-100 pb-4">
                      Required Qualifications &amp; Mindset
                    </h2>
                    <ul className="space-y-4">
                      {role.requirements.map((req, idx) => (
                        <li key={idx} className="flex items-start gap-3 text-sm text-slate-700">
                          <ChevronRight className="w-5 h-5 text-navy flex-shrink-0 mt-0.5" />
                          <span className="leading-relaxed">{req}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {role.niceToHave.length > 0 && (
                  <div className="bg-white p-8 rounded border border-slate-200 shadow-sm space-y-6">
                    <h2 className="font-serif text-2xl font-bold text-navy border-b border-slate-100 pb-4">
                      Preferred Background &amp; Distinctions
                    </h2>
                    <ul className="space-y-4">
                      {role.niceToHave.map((nth, idx) => (
                        <li key={idx} className="flex items-start gap-3 text-sm text-slate-700">
                          <ChevronRight className="w-5 h-5 text-slate-400 flex-shrink-0 mt-0.5" />
                          <span className="leading-relaxed">{nth}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <Link
                  href="/careers"
                  className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500 hover:text-navy transition-colors pt-4"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back to all career opportunities
                </Link>
              </div>

              {/* Right: Live Application Form */}
              <div className="lg:col-span-5">
                <div className="sticky top-28">
                  <ApplicationForm
                    roleSlug={role.slug}
                    roleTitle={role.title}
                    applicationsAvailable={lookup.applicationsAvailable}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
