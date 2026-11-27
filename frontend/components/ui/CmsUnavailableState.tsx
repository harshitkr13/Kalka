import React from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { companyConfig } from '@/lib/config/company';

export interface CmsUnavailableStateProps {
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
}

export const CmsUnavailableState: React.FC<CmsUnavailableStateProps> = ({
  title = 'Information Temporarily Unavailable',
  description = 'We are unable to retrieve live published records right now. Please refresh in a moment or contact our advisory desk directly.',
  backHref,
  backLabel = 'Return Home',
}) => {
  return (
    <div
      role="status"
      className="p-10 sm:p-12 rounded-xl bg-white border border-amber-200 text-center max-w-2xl mx-auto space-y-4 shadow-sm"
    >
      <div className="w-12 h-12 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mx-auto">
        <AlertTriangle className="w-6 h-6" aria-hidden="true" />
      </div>
      <h2 className="font-serif text-2xl font-bold text-navy">{title}</h2>
      <p className="text-sm text-slate-600 leading-relaxed">{description}</p>
      <p className="text-xs text-slate-500">
        Direct Desk:{' '}
        <a
          href={companyConfig.emailHref}
          className="text-navy font-semibold underline font-mono break-all"
        >
          {companyConfig.email}
        </a>
      </p>
      {backHref && (
        <div className="pt-2">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-navy hover:text-gold-dark transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>
        </div>
      )}
    </div>
  );
};
