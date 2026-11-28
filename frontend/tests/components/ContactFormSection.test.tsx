import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContactFormSection } from '@/app/contact/ContactFormSection';
import * as leadsApi from '@/lib/api/leads';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/contexts/SiteSettingsContext', () => ({
  useSiteSettings: () => null,
}));

vi.mock('@/lib/analytics', () => ({
  trackWhatsAppClick: vi.fn(),
  trackEmailClick: vi.fn(),
  trackContactFormStart: vi.fn(),
  trackContactFormSubmit: vi.fn(),
}));

describe('ContactFormSection', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function fillValidForm() {
    fireEvent.change(screen.getByLabelText(/Full Name \*/i), { target: { value: 'Meera Nair' } });
    fireEvent.change(screen.getByLabelText(/Corporate Email \*/i), {
      target: { value: 'meera@enterprise.in' },
    });
    fireEvent.change(screen.getByLabelText(/Organization \/ Enterprise \*/i), {
      target: { value: 'Apex Advisory' },
    });
    fireEvent.change(screen.getByLabelText(/Direct Phone \*/i), {
      target: { value: '+91 98100 11223' },
    });
    fireEvent.change(screen.getByLabelText(/Brief \/ Communication Objectives \*/i), {
      target: { value: 'Requesting strategic communications consultation for Q4 announcement.' },
    });
  }

  it('prevents duplicate submit during loading and renders confirmation reference on success', async () => {
    let resolveSubmit!: (value: { success: boolean; data: leadsApi.PublicContactResponse }) => void;
    const submitSpy = vi.spyOn(leadsApi, 'submitPublicContact').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSubmit = resolve;
        })
    );

    render(<ContactFormSection />);
    fillValidForm();

    const submitBtn = screen.getByRole('button', { name: /Transmit Strategic Consultation Request/i });
    fireEvent.click(submitBtn);

    expect(screen.getByRole('button', { name: /Transmitting Inquiry/i })).toBeDisabled();
    expect(submitSpy).toHaveBeenCalledTimes(1);

    resolveSubmit({
      success: true,
      data: { reference: 'KCO-INQ-9042', status: 'NEW', fullName: 'Meera Nair', company: 'Apex Advisory' },
    });

    await waitFor(() => {
      expect(screen.getAllByText(/KCO-INQ-9042/).length).toBeGreaterThan(0);
    });
  });

  it('preserves typed inputs and renders recoverable error when API returns an error', async () => {
    vi.spyOn(leadsApi, 'submitPublicContact').mockResolvedValue({
      success: false,
      error: 'Validation failed on contact email',
    });

    render(<ContactFormSection />);
    fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /Transmit Strategic Consultation Request/i }));

    await waitFor(() => {
      expect(screen.getByText(/Validation failed on contact email/i)).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/Full Name \*/i)).toHaveValue('Meera Nair');
  });

  it('hides optional WhatsApp and social channels when cleared in website settings', () => {
    render(
      <ContactFormSection
        settings={{
          siteName: 'Kalka Co.',
          siteTagline: 'Strategic Impact',
          contactEmail: 'custom@kalka.co',
          contactPhone: '+91 99999 00001',
          whatsappNumber: '',
          businessHours: '',
          primaryOffice: 'New Delhi',
          socialLinks: {},
          seoDefaults: { title: 'Kalka Co.', description: 'PR' },
          isMaintenanceMode: false,
        }}
      />
    );

    expect(screen.getAllByText('custom@kalka.co').length).toBeGreaterThan(0);
    expect(screen.queryByText(/WhatsApp:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Official Social Channels/i)).not.toBeInTheDocument();
  });
});
