import type { Metadata } from 'next';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { SectionHeader } from '@/components/editorial/SectionHeader';
import { ShieldCheck } from 'lucide-react';
import { Tilt } from '@/components/core/tilt';
import { CmsUnavailableState } from '@/components/ui/CmsUnavailableState';
import { getPublicClientsState } from '@/lib/api/publicContent';
import { FinalCta } from '@/sections/home/FinalCta';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Clients & Associated Organizations | Kalka Co. Media Consultancy',
  description: 'Associated brands, organizations, and clients advised by Kalka Co. Media Consultancy.',
  alternates: {
    canonical: '/clients',
  },
  openGraph: {
    title: 'Clients & Associated Organizations | Kalka Co. Media Consultancy',
    description: 'Associated brands, organizations, and clients advised by Kalka Co. Media Consultancy.',
    url: 'https://kalka.co/clients',
    siteName: 'Kalka Co. Media Consultancy',
    type: 'website',
    images: ['/assets/social/og-default.jpg'],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Clients & Associated Organizations | Kalka Co. Media Consultancy',
    description: 'Associated brands, organizations, and clients advised by Kalka Co. Media Consultancy.',
    images: ['/assets/social/og-default.jpg'],
  },
};

export default async function ClientsPage() {
  const result = await getPublicClientsState();
  const clients = result.status === 'ok' ? result.data : [];

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col justify-between">
      <Navbar />

      <main id="main-content" className="flex-1">
        <section className="bg-navy-deep text-white pt-10 pb-12 sm:pt-12 sm:pb-14 lg:pt-14 lg:pb-16 border-b border-navy-border text-left relative overflow-hidden">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <span className="text-xs font-semibold tracking-wider uppercase text-gold py-1 px-3 rounded-full bg-gold/10 border border-gold/25 inline-block font-mono">
              Client Portfolio
            </span>
            <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white max-w-4xl leading-[1.15]">
              Associated Brands & Organizations
            </h1>
            <p className="text-base sm:text-lg lg:text-xl text-slate-300 max-w-3xl leading-relaxed font-light">
              We operate under mutual non-disclosure and strict executive confidentiality, supporting brands, organizations, and industry leaders.
            </p>
          </div>
        </section>

        <section className="py-12 sm:py-16 lg:py-20 bg-white border-b border-slate-200 text-left">
          <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <SectionHeader
              overline="Roster"
              title="Publicly Associated Brands"
              description="Associated organizations and clients where public representation is maintained."
            />

            {result.status === 'unavailable' ? (
              <CmsUnavailableState
                title="Client Portfolio Temporarily Unavailable"
                description="We are unable to retrieve approved client representation records right now. Please refresh shortly."
              />
            ) : clients.length > 0 ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  {clients.map((client, idx) => (
                    <Tilt key={idx} rotationFactor={8} isRevese className="h-full">
                      <div
                        className="p-6 border border-slate-200 rounded-lg bg-slate-50/40 space-y-3 hover:border-gold transition-colors flex flex-col justify-between h-full"
                      >
                        <div>
                          {client.logo ? (
                            <div className="mb-3">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={client.logo} alt={client.name} className="h-10 object-contain" />
                            </div>
                          ) : null}
                          <h3 className="font-serif text-xl font-bold text-navy">
                            {client.name}
                          </h3>
                          {client.industry && (
                            <p className="text-xs text-slate-500 mt-1 font-mono">{client.industry}</p>
                          )}
                        </div>
                      </div>
                    </Tilt>
                  ))}
                </div>
              </>
            ) : (
              <div className="p-12 sm:p-16 rounded-xl bg-slate-50 border border-slate-200 text-center max-w-2xl mx-auto space-y-4 shadow-sm">
                <div className="w-14 h-14 rounded-full bg-navy/5 border border-navy/10 flex items-center justify-center text-navy mx-auto">
                  <ShieldCheck className="w-7 h-7 text-gold-dark" />
                </div>
                <h3 className="font-serif text-2xl font-bold text-navy">
                  Client Representation Archives
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Client representations and institutional advisory engagements are governed by strict mutual non-disclosure agreements. Public representation archives are published following formal advisory clearance.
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
