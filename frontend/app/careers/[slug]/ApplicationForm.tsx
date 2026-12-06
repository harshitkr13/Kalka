'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { submitCareerApplication } from '@/lib/api/careerApplications';
import { companyConfig } from '@/lib/config/company';
import {
  CheckCircle2,
  Send,
  ShieldCheck,
  AlertCircle,
  Upload,
  FileText,
  X,
} from 'lucide-react';

const MAX_RESUME_BYTES = 5 * 1024 * 1024;

function isValidHttpUrlClient(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

interface ApplicationFormProps {
  roleSlug: string;
  roleTitle: string;
  applicationsAvailable?: boolean;
}

export const ApplicationForm: React.FC<ApplicationFormProps> = ({
  roleSlug,
  roleTitle,
  applicationsAvailable = true,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    relevantExperience: '',
    linkedinUrl: '',
    portfolioUrl: '',
    coverNote: '',
    hp_website_url: '',
  });

  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [submittedApplicant, setSubmittedApplicant] = useState<{
    fullName: string;
    email: string;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    if (errorMessage) setErrorMessage('');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) {
      setResumeFile(null);
      return;
    }

    const isPdfExt = file.name.toLowerCase().endsWith('.pdf');
    const isPdfMime =
      !file.type ||
      file.type === 'application/pdf' ||
      file.type === 'application/x-pdf';

    if (!isPdfExt || !isPdfMime) {
      setErrorMessage('Only PDF (.pdf) resume documents are accepted.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setResumeFile(null);
      return;
    }

    if (file.size === 0) {
      setErrorMessage('The selected PDF file appears to be empty.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setResumeFile(null);
      return;
    }

    if (file.size > MAX_RESUME_BYTES) {
      setErrorMessage('Resume PDF must not exceed 5 MB.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setResumeFile(null);
      return;
    }

    setResumeFile(file);
    if (errorMessage) setErrorMessage('');
  };

  const clearSelectedFile = () => {
    setResumeFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanName = formData.fullName.trim();
    const cleanEmail = formData.email.trim();
    const cleanPhone = formData.phone.trim();
    const cleanLinkedin = formData.linkedinUrl.trim();
    const cleanPortfolio = formData.portfolioUrl.trim();
    const cleanCoverNote = formData.coverNote.trim();

    if (!cleanName || !cleanEmail || !cleanPhone) {
      setErrorMessage('Please complete all required applicant fields (*).');
      return;
    }

    if (cleanName.length < 2) {
      setErrorMessage('Full name must be at least 2 characters.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage('Please provide a valid email address.');
      return;
    }

    if (!/^[+\d\s().-]+$/.test(cleanPhone) || cleanPhone.replace(/\D/g, '').length < 6) {
      setErrorMessage('Please provide a valid contact phone number (at least 6 digits).');
      return;
    }

    if (cleanLinkedin && !isValidHttpUrlClient(cleanLinkedin)) {
      setErrorMessage('LinkedIn URL must start with http:// or https://.');
      return;
    }

    if (cleanPortfolio && !isValidHttpUrlClient(cleanPortfolio)) {
      setErrorMessage('Portfolio URL must start with http:// or https://.');
      return;
    }

    if (cleanCoverNote.length > 3000) {
      setErrorMessage('Cover note must not exceed 3,000 characters.');
      return;
    }

    if (!resumeFile) {
      setErrorMessage('Please attach your resume in PDF format (max 5 MB).');
      return;
    }

    if (!privacyAcknowledged) {
      setErrorMessage('Please confirm the applicant privacy notice before submitting.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');

    try {
      const payload = new FormData();
      payload.set('fullName', formData.fullName.trim());
      payload.set('email', formData.email.trim());
      payload.set('phone', formData.phone.trim());
      if (formData.relevantExperience.trim()) {
        payload.set('relevantExperience', formData.relevantExperience.trim());
      }
      if (formData.linkedinUrl.trim()) {
        payload.set('linkedinUrl', formData.linkedinUrl.trim());
      }
      if (formData.portfolioUrl.trim()) {
        payload.set('portfolioUrl', formData.portfolioUrl.trim());
      }
      if (formData.coverNote.trim()) {
        payload.set('coverNote', formData.coverNote.trim());
      }
      payload.set('privacyAcknowledged', 'true');
      if (formData.hp_website_url) {
        payload.set('hp_website_url', formData.hp_website_url);
      }
      payload.set('resume', resumeFile);

      const result = await submitCareerApplication(roleSlug, payload);

      if (result.success && result.data) {
        setSubmittedRef(result.data.applicationRef);
        setSubmittedApplicant({
          fullName: formData.fullName.trim(),
          email: formData.email.trim(),
        });
        setFormData({
          fullName: '',
          email: '',
          phone: '',
          relevantExperience: '',
          linkedinUrl: '',
          portfolioUrl: '',
          coverNote: '',
          hp_website_url: '',
        });
        setResumeFile(null);
        setPrivacyAcknowledged(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else {
        setErrorMessage(
          result.error || 'Unable to submit your application right now. Please try again.'
        );
      }
    } catch {
      setErrorMessage('A network error occurred while submitting your application.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!applicationsAvailable) {
    return (
      <div className="bg-white p-8 rounded border border-amber-200 shadow-premium space-y-5">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold uppercase tracking-wider">
            <span>Intake Paused</span>
          </div>
          <h3 className="font-serif text-2xl font-bold text-navy">
            Online Applications Temporarily Unavailable
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            Online portal submissions for <strong>{roleTitle}</strong> are currently unavailable. Please check back later or contact our talent desk directly:
          </p>
        </div>
        <div className="p-4 rounded bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-2">
          <div>
            <strong>Email:</strong>{' '}
            <a href={companyConfig.emailHref} className="text-navy font-semibold underline break-all">
              {companyConfig.email}
            </a>
          </div>
          <div>
            <Link href="/contact" className="text-navy font-semibold underline hover:text-gold-ink">
              Contact Counsel &amp; Talent Desk &rarr;
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (submittedRef) {
    return (
      <div className="bg-white p-8 rounded border border-emerald-200 shadow-premium text-center space-y-6">
        <div className="w-14 h-14 mx-auto rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <h3 className="font-serif text-2xl font-bold text-navy">
            Application Received
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            Thank you for applying for <strong>{roleTitle}</strong>. Your credentials and resume have been securely recorded for review by our talent desk.
          </p>
        </div>
        <div className="p-4 rounded bg-slate-50 border border-slate-200 text-xs text-slate-600 text-left space-y-1.5">
          <p>
            <strong>Reference ID:</strong>{' '}
            <span className="font-mono font-semibold text-navy">{submittedRef}</span>
          </p>
          {submittedApplicant && (
            <>
              <p><strong>Applicant:</strong> {submittedApplicant.fullName}</p>
              <p><strong>Email:</strong> {submittedApplicant.email}</p>
            </>
          )}
          <p><strong>Status:</strong> RECEIVED</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setSubmittedRef(null);
            setSubmittedApplicant(null);
          }}
        >
          Close Confirmation
        </Button>
      </div>
    );
  }

  return (
    <div className="bg-white p-8 rounded border border-slate-200 shadow-premium space-y-6">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-gold/10 text-gold-dark text-xs font-semibold uppercase tracking-wider">
          <span>Apply for this Role</span>
        </div>
        <h3 className="font-serif text-2xl font-bold text-navy">
          Candidate Application
        </h3>
        <p className="text-xs text-slate-500 leading-relaxed">
          Submit your credentials and PDF resume. Applications are reviewed privately by authorized Kalka Co. recruitment staff.
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {/* Lightweight Honeypot */}
        <div className="sr-only" aria-hidden="true">
          <label htmlFor="career-hp-website">Company Website</label>
          <input
            id="career-hp-website"
            name="hp_website_url"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={formData.hp_website_url}
            onChange={handleChange}
          />
        </div>

        <div>
          <label htmlFor="career-fullName" className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
            Full Name *
          </label>
          <Input
            id="career-fullName"
            name="fullName"
            placeholder="e.g. Ananya Sharma"
            value={formData.fullName}
            onChange={handleChange}
            disabled={isSubmitting}
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="career-email" className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
              Email Address *
            </label>
            <Input
              id="career-email"
              type="email"
              name="email"
              placeholder="name@domain.com"
              value={formData.email}
              onChange={handleChange}
              disabled={isSubmitting}
              required
            />
          </div>
          <div>
            <label htmlFor="career-phone" className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
              Direct Phone *
            </label>
            <Input
              id="career-phone"
              type="tel"
              name="phone"
              placeholder="+91 98110 00000"
              value={formData.phone}
              onChange={handleChange}
              disabled={isSubmitting}
              required
            />
          </div>
        </div>

        <div>
          <label htmlFor="career-relevantExperience" className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
            Relevant Experience
          </label>
          <Input
            id="career-relevantExperience"
            name="relevantExperience"
            placeholder="e.g. 5 years in Corporate PR & Policy Communications"
            value={formData.relevantExperience}
            onChange={handleChange}
            disabled={isSubmitting}
          />
        </div>

        <div>
          <label htmlFor="career-linkedinUrl" className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
            LinkedIn Profile URL
          </label>
          <Input
            id="career-linkedinUrl"
            type="url"
            name="linkedinUrl"
            placeholder="https://linkedin.com/in/yourprofile"
            value={formData.linkedinUrl}
            onChange={handleChange}
            disabled={isSubmitting}
          />
        </div>

        <div>
          <label htmlFor="career-portfolioUrl" className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
            Portfolio / Published Work URL
          </label>
          <Input
            id="career-portfolioUrl"
            type="url"
            name="portfolioUrl"
            placeholder="https://yourportfolio.com or article link"
            value={formData.portfolioUrl}
            onChange={handleChange}
            disabled={isSubmitting}
          />
        </div>

        <div>
          <label htmlFor="career-resume" className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
            Resume / CV (PDF only, Max 5 MB) *
          </label>
          <div className="border border-dashed border-slate-300 rounded-md p-3 bg-slate-50/70 focus-within:ring-2 focus-within:ring-gold focus-within:border-gold">
            <input
              ref={fileInputRef}
              id="career-resume"
              name="resume"
              type="file"
              accept=".pdf,application/pdf"
              onChange={handleFileChange}
              disabled={isSubmitting}
              className="sr-only"
            />
            {resumeFile ? (
              <div className="flex items-center justify-between gap-2 text-xs text-slate-700">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-navy flex-shrink-0" />
                  <span className="truncate font-medium">{resumeFile.name}</span>
                  <span className="text-slate-400 flex-shrink-0">
                    ({(resumeFile.size / 1024).toFixed(0)} KB)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={clearSelectedFile}
                  disabled={isSubmitting}
                  className="p-1 text-slate-400 hover:text-red-600"
                  aria-label="Remove selected resume"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <label
                htmlFor="career-resume"
                className="flex items-center justify-center gap-2 text-xs text-slate-600 hover:text-navy cursor-pointer py-1.5"
              >
                <Upload className="w-4 h-4 text-gold-ink" />
                <span>Choose PDF resume (maximum 5 MB)</span>
              </label>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="career-coverNote" className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
            Executive Summary / Cover Note
          </label>
          <Textarea
            id="career-coverNote"
            name="coverNote"
            rows={4}
            placeholder="Outline your strategic communications background and why this role resonates with your practice."
            value={formData.coverNote}
            onChange={handleChange}
            disabled={isSubmitting}
          />
        </div>

        <div className="pt-1">
          <label className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed cursor-pointer">
            <input
              id="career-privacy"
              type="checkbox"
              checked={privacyAcknowledged}
              onChange={(e) => {
                setPrivacyAcknowledged(e.target.checked);
                if (errorMessage) setErrorMessage('');
              }}
              disabled={isSubmitting}
              className="mt-0.5 rounded border-slate-300 text-navy focus:ring-gold"
              required
            />
            <span>
              I understand that my application details and uploaded PDF resume will be processed solely to evaluate my candidacy for this role under Kalka Co.&apos;s{' '}
              <Link href="/privacy-policy" className="text-navy underline hover:text-gold-ink">
                Privacy Policy
              </Link>
              . *
            </span>
          </label>
        </div>

        <div className="pt-2">
          <Button
            type="submit"
            variant="gold"
            size="lg"
            className="w-full"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <span className="flex items-center justify-center gap-2">
                <span className="w-4 h-4 border-2 border-navy border-t-transparent rounded-full animate-spin" />
                Submitting Application...
              </span>
            ) : (
              <span className="flex items-center justify-center gap-2">
                <Send className="w-4 h-4" />
                Submit Application
              </span>
            )}
          </Button>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500 justify-center pt-2">
          <ShieldCheck className="w-4 h-4 text-gold-ink" />
          <span>Confidential recruitment submission &bull; Authorized HR review only</span>
        </div>
      </form>
    </div>
  );
};
