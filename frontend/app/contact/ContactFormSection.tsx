'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { BackendConnectionBanner } from '@/components/ui/BackendConnectionBanner';
import { useBackendAvailability } from '@/contexts/BackendAvailabilityContext';
import { 
  PhoneCall, 
  Mail, 
  MapPin, 
  ShieldAlert, 
  Send, 
  CheckCircle2, 
  MessageSquare, 
  ExternalLink,
  ShieldCheck,
  HelpCircle,
  X,
  AlertTriangle,
  Clock
} from 'lucide-react';
import { submitPublicContact, PublicContactResponse } from '@/lib/api/leads';
import { companyConfig, getVerifiedSocialLinks, SocialPlatform } from '@/lib/config/company';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';
import type { PublicCollectionResult, PublicOfficeItem, PublicSettingsData } from '@/lib/api/publicContent';
import {
  trackWhatsAppClick,
  trackEmailClick,
  trackContactFormStart,
  trackContactFormSubmit,
} from '@/lib/analytics';

const urgencyLevels = [
  { value: 'standard', label: 'Standard Strategic Consultation (Response within 24 business hours)' },
  { value: 'priority', label: 'High-Priority Executive Briefing (Response within 4 business hours)' },
  { value: 'crisis', label: 'Acute Crisis Incident (Immediate 60-Minute Activation)' },
];

export interface ContactFormSectionProps {
  officesState?: PublicCollectionResult<PublicOfficeItem>;
  settings?: PublicSettingsData | null;
}

export const ContactFormSection: React.FC<ContactFormSectionProps> = ({
  officesState,
  settings: propSettings,
}) => {
  const searchParams = useSearchParams();
  const ctxSettings = useSiteSettings();
  const resolvedSettings = propSettings !== undefined ? propSettings : ctxSettings;
  const hasLoadedSettings = resolvedSettings !== null;

  // Read URL search params
  const serviceParam = searchParams.get('service');
  const serviceNameParam = searchParams.get('serviceName');
  const typeParam = searchParams.get('type');

  const [inquiryType, setInquiryType] = useState('corporate');
  const [selectedService, setSelectedService] = useState<{ slug: string; name: string } | null>(null);
  const [urgency, setUrgency] = useState('standard');
  const [honeypot, setHoneypot] = useState('');

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    whatsapp: '',
    organization: '',
    designation: '',
    message: '',
  });

  const availability = useBackendAvailability();
  const submissionInFlightRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [hasTrackedStart, setHasTrackedStart] = useState(false);
  const [submissionResult, setSubmissionResult] = useState<PublicContactResponse | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [submissionOutcomeUnknown, setSubmissionOutcomeUnknown] = useState(false);

  const contactEmail = resolvedSettings?.contactEmail || companyConfig.email;
  const contactEmailHref = `mailto:${contactEmail}`;
  const contactPhones = resolvedSettings?.contactPhone
    ? resolvedSettings.contactPhone
        .split('/')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((display) => {
          const clean = display.replace(/[^0-9+]/g, '');
          return { display, raw: clean, href: `tel:${clean}` };
        })
    : companyConfig.phones;

  const waRaw = hasLoadedSettings
    ? resolvedSettings.whatsappNumber?.trim() || ''
    : companyConfig.whatsapp.display;
  const waDigits = waRaw.replace(/[^0-9]/g, '');
  const waFullDigits = waDigits.length === 10 ? `91${waDigits}` : waDigits;
  const waDisplay = waRaw || null;
  const waUrl = waFullDigits
    ? `https://wa.me/${waFullDigits}?text=${encodeURIComponent(`Hello ${resolvedSettings?.siteName || companyConfig.name}`)}`
    : null;
  const waUrgentUrl = waFullDigits
    ? `https://wa.me/${waFullDigits}?text=${encodeURIComponent('Urgent Consultation Inquiry - Kalka Co')}`
    : null;
  const businessHoursDisplay = hasLoadedSettings
    ? resolvedSettings.businessHours?.trim() || null
    : companyConfig.businessHours;

  const verifiedSocialLinks: Array<{ platform: SocialPlatform; label: string; url: string }> = resolvedSettings
    ? (
        [
          { platform: 'linkedin' as const, label: 'LinkedIn', url: resolvedSettings.socialLinks?.linkedin },
          { platform: 'instagram' as const, label: 'Instagram', url: resolvedSettings.socialLinks?.instagram },
          { platform: 'x' as const, label: 'X (Twitter)', url: resolvedSettings.socialLinks?.twitter },
          { platform: 'facebook' as const, label: 'Facebook', url: resolvedSettings.socialLinks?.facebook },
          { platform: 'youtube' as const, label: 'YouTube', url: resolvedSettings.socialLinks?.youtube },
        ] as Array<{ platform: SocialPlatform; label: string; url?: string }>
      ).filter((s): s is { platform: SocialPlatform; label: string; url: string } => Boolean(s.url && /^https:\/\//i.test(s.url)))
    : getVerifiedSocialLinks();

  const markFormStarted = () => {
    if (!hasTrackedStart) {
      setHasTrackedStart(true);
      trackContactFormStart();
    }
  };

  // Sync initial query params on mount
  useEffect(() => {
    if (serviceParam) {
      setSelectedService({
        slug: serviceParam,
        name: serviceNameParam || serviceParam,
      });
      setInquiryType('corporate');
    }
    if (typeParam && ['corporate', 'crisis', 'media', 'talent'].includes(typeParam.toLowerCase())) {
      setInquiryType(typeParam.toLowerCase());
    }
  }, [serviceParam, serviceNameParam, typeParam]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || submissionInFlightRef.current) {
      return;
    }

    submissionInFlightRef.current = true;
    setIsSubmitting(true);
    setSubmissionError(null);
    setSubmissionOutcomeUnknown(false);

    try {
      // If we already observed backend unavailability or an active warm-up check,
      // wait on the single-flight readiness check before dispatching POST /contact.
      if (availability.status === 'unavailable' || availability.status === 'checking') {
        const readiness = await availability.ensureReady();
        if (!isMountedRef.current) {
          return;
        }
        if (!readiness.ready) {
          trackContactFormSubmit(false);
          setSubmissionError(
            readiness.error ||
              'Our server is still starting (~1 minute). Your inquiry details remain preserved below—please select Submit again once connected or reach our desk directly.'
          );
          return;
        }
      }

      if (!isMountedRef.current) {
        return;
      }

      const res = await submitPublicContact({
        fullName: formData.fullName.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        whatsapp: formData.whatsapp.trim() || undefined,
        company: formData.organization.trim(),
        designation: formData.designation.trim() || undefined,
        enquiryType: inquiryType,
        service: selectedService?.name || undefined,
        serviceSlug: selectedService?.slug || undefined,
        urgency: urgency as 'standard' | 'priority' | 'crisis',
        message: formData.message.trim(),
        source: selectedService?.slug ? 'SERVICE_ENQUIRY' : 'CONTACT_FORM',
        sourcePage: typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/contact',
        consent: true,
        hp_company_sec: honeypot || undefined,
      });

      if (res.success && res.data) {
        trackContactFormSubmit(true);
        setSubmissionResult(res.data);
        setIsSubmitted(true);
      } else {
        trackContactFormSubmit(false);
        setSubmissionOutcomeUnknown(Boolean(res.isOutcomeUnknown));
        setSubmissionError(
          res.message || res.error || 'We encountered an error processing your brief. Please verify your details.'
        );
        if (res.isAvailabilityError && !res.isOutcomeUnknown) {
          void availability.ensureReady();
        }
      }
    } catch {
      trackContactFormSubmit(false);
      setSubmissionOutcomeUnknown(true);
      setSubmissionError(
        `Unable to confirm transmission with the communications server. Your inputs remain preserved below without automatic resending.`
      );
    } finally {
      submissionInFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setIsSubmitted(false);
    setSubmissionResult(null);
    setSubmissionError(null);
    setSubmissionOutcomeUnknown(false);
    setFormData({
      fullName: '',
      email: '',
      phone: '',
      whatsapp: '',
      organization: '',
      designation: '',
      message: '',
    });
    setHoneypot('');
  };

  return (
    <section className="py-10 sm:py-14 lg:py-16">
      <div className="max-w-container mx-auto px-4 sm:px-6 lg:px-8 space-y-10 sm:space-y-12">
        
        {/* Priority Response Desk Console */}
        <div className="p-5 sm:p-6 lg:p-7 rounded-xl bg-white border border-slate-200/90 shadow-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-6 transition-all hover:border-slate-300">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-lg bg-navy/5 border border-navy/10 flex items-center justify-center flex-shrink-0 text-navy mt-0.5">
              <ShieldAlert className="w-5 h-5 text-navy" />
            </div>
            <div className="space-y-1">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-gold-ink font-mono block">
                  Priority Response Desk
                </span>
              </div>
              <h2 className="font-serif text-lg sm:text-xl font-bold text-navy">
                Facing an Active Media or Regulatory Incident?
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 max-w-2xl leading-relaxed">
                Our crisis command protocols activate immediately. Reach our priority hotline or direct WhatsApp channel.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 w-full lg:w-auto">
            <a
              href={contactPhones[0]?.href || companyConfig.phones[0].href}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg bg-navy hover:bg-navy-surface text-white text-xs font-medium tracking-normal transition-colors font-mono shadow-subtle border border-navy"
            >
              <PhoneCall className="w-3.5 h-3.5 text-gold" aria-hidden="true" />
              <span>Call Hotline: {contactPhones[0]?.display || companyConfig.phones[0].display}</span>
            </a>
            {waUrgentUrl && waDisplay && (
              <a
                href={waUrgentUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackWhatsAppClick('contact_priority_desk')}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg bg-white hover:bg-slate-50 text-navy text-xs font-medium tracking-normal transition-colors font-mono border border-slate-300 shadow-subtle"
              >
                <MessageSquare className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span>WhatsApp: {waDisplay}</span>
              </a>
            )}
          </div>
        </div>

        {/* Main Form & Direct Info Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          
          {/* Form Side */}
          <div className="lg:col-span-7 bg-white p-5 sm:p-8 lg:p-9 rounded-xl border border-slate-200/90 shadow-subtle">
            <div className="mb-7 space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-gold-ink block font-mono">
                Initiate Consultation
              </span>
              <h2 className="font-serif text-2xl sm:text-3xl font-bold text-navy">
                Advisory Consultation Request
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Please specify your institutional context and preferred engagement horizon. All inquiries are protected by our advisory confidentiality protocols.
              </p>
            </div>

            {/* Contextual Practice Banner if arriving from a service page */}
            {selectedService && (
              <div className="mb-6 p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase font-bold tracking-wider text-amber-800 bg-amber-200/60 px-2 py-0.5 rounded">
                    Practice
                  </span>
                  <span className="font-serif font-bold text-navy text-sm">
                    {selectedService.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedService(null)}
                  className="text-slate-500 hover:text-navy text-xs inline-flex items-center gap-1 font-medium transition-colors min-h-[44px] px-2 rounded"
                  title="Remove practice context"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            )}

            {/* Inquiry Type Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-7 p-1 bg-slate-100/90 rounded-lg border border-slate-200/80">
              {[
                { id: 'corporate', label: 'Corporate' },
                { id: 'crisis', label: 'Crisis Advisory' },
                { id: 'media', label: 'Press & Media' },
                { id: 'talent', label: 'Partnership' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInquiryType(tab.id)}
                  className={`py-2 px-3 min-h-[44px] text-xs font-semibold rounded-md transition-all ${
                    inquiryType === tab.id
                      ? 'bg-navy text-white shadow-subtle'
                      : 'text-slate-600 hover:text-navy hover:bg-white/60'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {isSubmitted && submissionResult ? (
              <div className="p-8 sm:p-10 rounded-xl bg-emerald-50/70 border border-emerald-200 text-center space-y-6 animate-fadeIn">
                <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 border border-emerald-300 flex items-center justify-center text-emerald-700 shadow-sm">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div className="space-y-2">
                  <span className="inline-block text-xs font-mono font-semibold uppercase tracking-widest text-emerald-800 bg-emerald-100 px-3 py-1 rounded-full border border-emerald-200">
                    Transmission Verified • Ref: {submissionResult.reference}
                  </span>
                  <h3 className="font-serif text-2xl sm:text-3xl font-bold text-navy mt-2">
                    Inquiry Securely Transmitted
                  </h3>
                  <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                    Thank you, <strong>{formData.fullName}</strong>. Your consultation brief for <strong>{formData.organization}</strong> has been logged and routed to our team.
                  </p>
                </div>

                <div className="p-5 rounded-lg bg-white border border-slate-200 text-xs text-slate-600 text-left max-w-md mx-auto space-y-2 shadow-sm">
                  <div className="flex justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500 font-medium">Reference Identifier:</span>
                    <span className="font-mono font-bold text-navy">{submissionResult.reference}</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500 font-medium">Enquiry Classification:</span>
                    <span className="font-semibold text-navy uppercase">{inquiryType}</span>
                  </div>
                  {selectedService && (
                    <div className="flex justify-between border-b border-slate-100 pb-2">
                      <span className="text-slate-500 font-medium">Practice Area:</span>
                      <span className="font-semibold text-navy">{selectedService.name}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-b border-slate-100 pb-2">
                    <span className="text-slate-500 font-medium">Response Horizon:</span>
                    <span className="font-semibold text-emerald-800">
                      {urgency === 'crisis'
                        ? 'Immediate 60-Minute Activation'
                        : urgency === 'priority'
                        ? 'Priority review within 4 business hours'
                        : 'Under 24 business hours standard briefing'}
                    </span>
                  </div>
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-500 font-medium">Direct Desk:</span>
                    <span className="font-semibold text-navy font-mono break-all">{companyConfig.email}</span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                  {waFullDigits && waDisplay && (
                    <a
                      href={`https://wa.me/${waFullDigits}?text=${encodeURIComponent(
                        `Hello Kalka Co. Team, following up regarding advisory enquiry reference: ${submissionResult.reference} for ${formData.organization}.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackWhatsAppClick('contact_confirmation')}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium tracking-normal transition-colors shadow-subtle font-mono"
                    >
                      <MessageSquare className="w-4 h-4" aria-hidden="true" />
                      WhatsApp Direct: {waDisplay}
                    </a>
                  )}
                  <a
                    href={`${contactEmailHref}?subject=${encodeURIComponent(
                      `Inquiry Reference ${submissionResult.reference} — ${formData.organization}`
                    )}`}
                    onClick={() => trackEmailClick('contact_confirmation')}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-navy hover:bg-navy-surface text-white text-xs font-medium tracking-normal transition-colors border border-navy-border shadow-subtle font-mono"
                  >
                    <Mail className="w-4 h-4 text-gold" aria-hidden="true" />
                    Email: {contactEmail}
                  </a>
                </div>

                <div className="pt-4 border-t border-emerald-200">
                  <Button variant="outline" size="sm" onClick={handleReset}>
                    Submit Another Inquiry
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6">
                <BackendConnectionBanner
                  variant="public"
                  hideWhenHealthy
                  title="Connecting to our inquiry desk"
                  description="Our server is starting or temporarily unavailable. Your entered details below remain preserved—you can submit again safely once connected."
                />

                {/* Error Banner */}
                {submissionError && (
                  <div
                    role="alert"
                    className={`p-4 rounded-lg border text-xs flex items-start gap-3 ${
                      submissionOutcomeUnknown
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-red-50 border-red-200 text-red-800'
                    }`}
                  >
                    <AlertTriangle
                      className={`w-5 h-5 shrink-0 mt-0.5 ${
                        submissionOutcomeUnknown ? 'text-amber-600' : 'text-red-600'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <strong className="block font-semibold">
                        {submissionOutcomeUnknown
                          ? 'Delivery Status Unconfirmed — Form Details Preserved'
                          : 'Submission Notice'}
                      </strong>
                      <p>{submissionError}</p>
                      <p className="text-slate-600 mt-1">
                        For urgent matters, reach our direct desk at{' '}
                        <a
                          href={companyConfig.emailHref}
                          onClick={() => trackEmailClick('contact_error_banner')}
                          className="underline font-medium text-navy font-mono break-all"
                        >
                          {companyConfig.email}
                        </a>{' '}
                        or call <span className="font-medium text-navy font-mono">{companyConfig.phones[0].display}</span> / <span className="font-medium text-navy font-mono">{companyConfig.phones[1].display}</span>.
                      </p>
                    </div>
                  </div>
                )}

                {/* Anti-spam Honeypot (Invisible to users) */}
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="hp_company_sec">Leave this field blank</label>
                  <input
                    id="hp_company_sec"
                    name="hp_company_sec"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label htmlFor="contact-fullName" className="block text-xs font-semibold text-slate-700 tracking-normal mb-1.5">
                      Full Name *
                    </label>
                    <Input
                      id="contact-fullName"
                      required
                      placeholder="e.g. Alok Sharma"
                      value={formData.fullName}
                      onFocus={markFormStarted}
                      onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-email" className="block text-xs font-semibold text-slate-700 tracking-normal mb-1.5">
                      Corporate Email *
                    </label>
                    <Input
                      id="contact-email"
                      required
                      type="email"
                      placeholder="name@company.com"
                      value={formData.email}
                      onFocus={markFormStarted}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label htmlFor="contact-organization" className="block text-xs font-semibold text-slate-700 tracking-normal mb-1.5">
                      Organization / Enterprise *
                    </label>
                    <Input
                      id="contact-organization"
                      required
                      placeholder="e.g. Enterprise Ltd."
                      value={formData.organization}
                      onFocus={markFormStarted}
                      onChange={(e) => setFormData({ ...formData, organization: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-designation" className="block text-xs font-semibold text-slate-700 tracking-normal mb-1.5">
                      Designation / Role
                    </label>
                    <Input
                      id="contact-designation"
                      placeholder="e.g. Managing Director / Communications Head"
                      value={formData.designation}
                      onFocus={markFormStarted}
                      onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label htmlFor="contact-phone" className="block text-xs font-semibold text-slate-700 tracking-normal mb-1.5">
                      Direct Phone *
                    </label>
                    <Input
                      id="contact-phone"
                      required
                      type="tel"
                      placeholder="+91 87450 01570"
                      value={formData.phone}
                      onFocus={markFormStarted}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-whatsapp" className="block text-xs font-semibold text-slate-700 tracking-normal mb-1.5">
                      WhatsApp Mobile (Optional)
                    </label>
                    <Input
                      id="contact-whatsapp"
                      type="tel"
                      placeholder="+91 87450 01570"
                      value={formData.whatsapp}
                      onFocus={markFormStarted}
                      onChange={(e) => setFormData({ ...formData, whatsapp: e.target.value })}
                    />
                  </div>
                </div>

                {/* Urgency Radio Selector */}
                <fieldset>
                  <legend className="block text-xs font-semibold text-slate-700 tracking-normal mb-2">
                    Engagement Urgency &amp; Protocol
                  </legend>
                  <div className="space-y-2">
                    {urgencyLevels.map((lvl) => (
                      <label
                        key={lvl.value}
                        htmlFor={`contact-urgency-${lvl.value}`}
                        className={`flex items-start sm:items-center gap-3 p-3 min-h-[44px] rounded-lg border text-xs cursor-pointer transition-all ${
                          urgency === lvl.value
                            ? 'bg-navy/[0.03] border-navy text-navy font-semibold ring-1 ring-navy/10'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50/80 hover:border-slate-300'
                        }`}
                      >
                        <input
                          id={`contact-urgency-${lvl.value}`}
                          type="radio"
                          name="urgency"
                          value={lvl.value}
                          checked={urgency === lvl.value}
                          onChange={(e) => setUrgency(e.target.value)}
                          className="text-navy focus:ring-navy mt-0.5 sm:mt-0"
                        />
                        <span>{lvl.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <div>
                  <label htmlFor="contact-message" className="block text-xs font-semibold text-slate-700 tracking-normal mb-1.5">
                    Brief / Communication Objectives *
                  </label>
                  <Textarea
                    id="contact-message"
                    required
                    rows={4}
                    placeholder="Outline your immediate communications objectives, corporate milestones, or challenges you wish to address under strict confidentiality."
                    value={formData.message}
                    onFocus={markFormStarted}
                    onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                  />
                </div>

                <div className="pt-2">
                  <Button
                    type="submit"
                    variant="gold"
                    size="lg"
                    className="w-full shadow-subtle hover:shadow-elevated transition-all font-semibold"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <span className="flex items-center justify-center gap-2">
                        <span className="w-4 h-4 border-2 border-navy border-t-transparent rounded-full animate-spin" />
                        Transmitting Inquiry...
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        <Send className="w-4 h-4" />
                        Transmit Strategic Consultation Request
                      </span>
                    )}
                  </Button>
                </div>

                <div className="flex items-center justify-center gap-2 text-xs text-slate-500 pt-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-gold flex-shrink-0" />
                  <span>Submissions are protected by strict professional confidentiality</span>
                </div>
              </form>
            )}
          </div>

          {/* Right: Direct Contact Desks */}
          <div className="lg:col-span-5">
            <div className="bg-navy p-5 sm:p-8 lg:p-9 rounded-xl text-white border border-navy-border/80 shadow-subtle space-y-6">
              <div className="space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-gold block font-mono">
                  Direct Channels
                </span>
                <h3 className="font-serif text-2xl font-bold text-white">
                  Direct Contact Desks
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Direct advisory channels for enterprise counsel and operational communications.
                </p>
              </div>
              
              <div className="space-y-3 text-xs">
                <div className="flex items-start gap-3 p-3 rounded-lg bg-navy-surface/50 border border-navy-border/50">
                  <Mail className="w-4 h-4 text-gold flex-shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="block text-slate-300 font-medium text-[11px]">Business Enquiries &amp; Counsel</span>
                    <a
                      href={contactEmailHref}
                      onClick={() => trackEmailClick('contact_sidebar_business')}
                      className="text-white hover:text-gold font-mono break-all font-semibold transition-colors"
                    >
                      {contactEmail}
                    </a>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-3 rounded-lg bg-navy-surface/50 border border-navy-border/50">
                  <Mail className="w-4 h-4 text-gold flex-shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="block text-slate-300 font-medium text-[11px]">Careers &amp; Talent</span>
                    <a
                      href={contactEmailHref}
                      onClick={() => trackEmailClick('contact_sidebar_careers')}
                      className="text-white hover:text-gold font-mono break-all font-semibold transition-colors"
                    >
                      {contactEmail}
                    </a>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-3 rounded-lg bg-navy-surface/50 border border-navy-border/50">
                  <PhoneCall className="w-4 h-4 text-gold flex-shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="block text-slate-300 font-medium text-[11px]">Direct Telephones</span>
                    <div className="space-y-1 mt-1 font-mono text-white font-medium">
                      {contactPhones.map((phone) => (
                        <a key={phone.raw || phone.display} href={phone.href} className="block hover:text-gold transition-colors">
                          {phone.display}
                        </a>
                      ))}
                    </div>
                  </div>
                </div>

                {waUrl && waDisplay && (
                  <div className="flex items-start gap-3 p-3 rounded-lg bg-navy-surface/50 border border-navy-border/50">
                    <MessageSquare className="w-4 h-4 text-gold flex-shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="block text-slate-300 font-medium text-[11px]">WhatsApp Desk</span>
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => trackWhatsAppClick('contact_sidebar')}
                        className="text-white hover:text-gold font-mono font-medium transition-colors"
                      >
                        {waDisplay}
                      </a>
                    </div>
                  </div>
                )}

                {businessHoursDisplay && (
                  <div className="flex items-start gap-3 p-3 rounded-lg bg-navy-surface/50 border border-navy-border/50">
                    <Clock className="w-4 h-4 text-gold flex-shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="block text-slate-300 font-medium text-[11px]">Business Hours</span>
                      <span className="text-white font-mono font-medium">{businessHoursDisplay}</span>
                    </div>
                  </div>
                )}

                {verifiedSocialLinks.length > 0 && (
                  <div className="p-3 rounded-lg bg-navy-surface/50 border border-navy-border/50 space-y-2">
                    <span className="block text-slate-300 font-medium text-[11px]">Official Social Channels</span>
                    <div className="flex flex-wrap gap-2">
                      {verifiedSocialLinks.map((social) => (
                        <a
                          key={social.platform}
                          href={social.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-navy-border bg-navy-deep/60 text-white hover:text-gold hover:border-gold/50 transition-colors"
                        >
                          <span>{social.label}</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-navy-border/70">
                <p className="text-xs text-slate-300 leading-relaxed">
                  Notice: Kalka Co. Media Consultancy does not accept unsolicited press releases for broad dissemination without prior advisory representation.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Confidentiality & Non-Disclosure */}
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 sm:p-8 lg:p-9 shadow-subtle">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 lg:gap-10">
            <div className="flex items-start gap-4 max-w-3xl">
              <div className="w-10 h-10 rounded-lg bg-gold/10 border border-gold/25 flex items-center justify-center flex-shrink-0 text-gold mt-0.5">
                <HelpCircle className="w-5 h-5 text-gold" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-serif text-xl sm:text-2xl font-bold text-navy">
                  Confidentiality & Non-Disclosure
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Prior to detailed narrative briefings, our compliance team executes unilateral or mutual Non-Disclosure Agreements (NDAs). We enforce rigid sector conflict firewalls to protect client competitive advantages.
                </p>
              </div>
            </div>

            <div className="flex-shrink-0 pt-4 lg:pt-0 border-t lg:border-t-0 border-slate-100">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1 text-xs">
                <span className="text-slate-500 font-medium block">Direct inquiries regarding conflicts:</span>
                <a
                  href="mailto:kalkacomediaconsultancy@gmail.com?subject=Confidentiality%20and%20Conflict%20Inquiry"
                  className="text-navy hover:text-gold font-semibold font-mono break-all underline decoration-slate-300 underline-offset-2 hover:decoration-gold transition-colors block"
                >
                  kalkacomediaconsultancy@gmail.com
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Location & Presence */}
        <div className="space-y-6 sm:space-y-8">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-gold-ink block font-mono">
              Firm Location
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-navy">
              Headquarters &amp; Communications Bureau
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Verified active office locations managed through our editorial registry.
            </p>
          </div>

          {officesState?.status === 'ok' ? (
            officesState.data.length > 0 ? (
              <div
                className={
                  officesState.data.length === 1
                    ? 'max-w-xl mx-auto'
                    : 'grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto'
                }
              >
                {officesState.data.map((office, idx) => (
                  <div
                    key={office.id}
                    className="bg-white rounded-xl border border-slate-200/90 shadow-subtle overflow-hidden space-y-6"
                  >
                    {idx === 0 && (
                      <div className="relative h-48 sm:h-56 w-full bg-slate-100">
                        <Image
                          src="/assets/office/office.webp"
                          alt={`${office.name} in ${office.city}, ${office.country}`}
                          fill
                          className="object-cover"
                          sizes="(max-width: 768px) 100vw, 600px"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-navy-deep/70 via-transparent to-transparent pointer-events-none" />
                        <div className="absolute bottom-3 left-4 right-4 text-white">
                          <span className="text-[10px] font-mono uppercase tracking-widest text-gold block font-semibold">
                            {office.isHeadquarters ? 'Primary Bureau' : 'Regional Desk'}
                          </span>
                          <span className="text-sm font-serif font-semibold">
                            {office.city}
                            {office.state ? `, ${office.state}` : ''}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className={`p-6 sm:p-7 ${idx === 0 ? 'pt-0' : ''} space-y-5`}>
                      <div className="space-y-1.5 border-b border-slate-100 pb-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-serif text-xl sm:text-2xl font-bold text-navy">
                            {office.name}
                          </span>
                          {office.isHeadquarters && (
                            <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-navy/5 text-navy font-mono font-bold uppercase tracking-wider shrink-0">
                              Headquarters
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-gold-ink font-mono">
                          {office.city}
                          {office.state ? `, ${office.state}` : ''}
                          {office.postalCode ? ` ${office.postalCode}` : ''}
                          {office.country ? ` • ${office.country}` : ''}
                        </p>
                      </div>

                      <div className="space-y-3 text-xs text-slate-600">
                        <div className="flex items-start gap-2 text-navy font-medium">
                          <MapPin className="w-4 h-4 text-gold-ink flex-shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{office.address}</span>
                        </div>

                        {office.mapUrl && (
                          <div>
                            <a
                              href={office.mapUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-navy transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-gold-ink" aria-hidden="true" />
                              <span>View on Maps</span>
                            </a>
                          </div>
                        )}

                        <div className="pt-3 border-t border-slate-100 space-y-1.5 font-mono text-xs text-slate-600">
                          {(office.businessHours || businessHoursDisplay) && (
                            <p>
                              <strong>Business Hours:</strong> {office.businessHours || businessHoursDisplay}
                            </p>
                          )}
                          <p>
                            <strong>Phones:</strong> {office.phone || contactPhones.map((p) => p.display).join(' / ')}
                          </p>
                          <p>
                            <strong>Email:</strong>{' '}
                            <span className="text-navy font-semibold break-all">
                              {office.email || contactEmail}
                            </span>
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="max-w-xl mx-auto p-8 rounded-xl bg-white border border-slate-200 text-center space-y-3 shadow-subtle">
                <p className="font-serif text-lg font-bold text-navy">
                  Direct Advisory Desk Available Online
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  No published physical office locations are currently listed. Reach our desk directly via{' '}
                  <a href={contactEmailHref} className="text-navy font-semibold underline font-mono break-all">
                    {contactEmail}
                  </a>{' '}
                  or our priority hotline above.
                </p>
              </div>
            )
          ) : (
            <div className="max-w-xl mx-auto p-8 rounded-xl bg-white border border-slate-200 text-center space-y-3 shadow-subtle">
              <p className="font-serif text-lg font-bold text-navy">
                Office Registry Temporarily Unavailable
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Live office directory details could not be loaded right now.
                {(!hasLoadedSettings || resolvedSettings.primaryOffice?.trim()) && (
                  <>
                    {' '}For immediate consultation in{' '}
                    <span className="font-medium text-navy">
                      {resolvedSettings?.primaryOffice?.trim() || companyConfig.location.display}
                    </span>
                    ,
                  </>
                )}{' '}
                contact{' '}
                <a href={contactEmailHref} className="text-navy font-semibold underline font-mono break-all">
                  {contactEmail}
                </a>
                .
              </p>
            </div>
          )}
        </div>

      </div>
    </section>
  );
};
