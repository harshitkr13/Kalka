import React from 'react';
import { LogoCloud } from '@/components/editorial/LogoCloud';
import {
  getPublicClientsState,
  PublicClientData,
  PublicCollectionResult,
} from '@/lib/api/publicContent';

export interface TrustSectionProps {
  clientsResult?: PublicCollectionResult<PublicClientData>;
}

export const TrustSection: React.FC<TrustSectionProps> = async ({ clientsResult }) => {
  const result = clientsResult ?? (await getPublicClientsState());

  if (result.status !== 'ok' || result.data.length === 0) {
    return null;
  }

  return (
    <section aria-label="Institutional Trust" className="border-b border-slate-200">
      <LogoCloud
        title="Associated Brands & Organizations"
        items={result.data}
      />
    </section>
  );
};
