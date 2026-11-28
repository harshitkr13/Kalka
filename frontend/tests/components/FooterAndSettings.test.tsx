import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Footer } from '@/components/layout/Footer';
import AdminSettingsPage from '@/app/admin/settings/page';
import * as opsApi from '@/lib/api/adminOperations';

vi.mock('@/contexts/SiteSettingsContext', () => ({
  useSiteSettings: () => null,
}));

vi.mock('@/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({
    hasPermission: (perm: string) => perm === 'settings:view' || perm === 'settings:manage',
  }),
}));

describe('Footer & AdminSettingsPage Synchronization', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('Footer hides cleared optional settings instead of resurrecting static defaults', () => {
    render(
      <Footer
        settings={{
          siteName: 'Kalka Advisory',
          siteTagline: 'Clear Presence',
          siteDescription: '',
          contactEmail: 'desk@kalka.co',
          contactPhone: '+91 98000 12345',
          whatsappNumber: '',
          businessHours: '',
          primaryOffice: '',
          socialLinks: {},
          seoDefaults: { title: 'Kalka', description: 'PR' },
          isMaintenanceMode: false,
        }}
      />
    );

    expect(screen.getByText('desk@kalka.co')).toBeInTheDocument();
    expect(screen.queryByText(/WhatsApp Desk/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Business Hours/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Official Channels/i)).not.toBeInTheDocument();
  });

  it('AdminSettingsPage forwards expectedUpdatedAt and displays 409 SETTINGS_CONFLICT cleanly', async () => {
    vi.spyOn(opsApi, 'fetchAdminSettings').mockResolvedValue({
      success: true,
      data: {
        siteName: 'Kalka Co.',
        siteTagline: 'Strategic Communication.',
        siteDescription: 'Overview',
        contactEmail: 'info@kalka.co',
        contactPhone: '+91 87450 01570',
        whatsappNumber: '',
        businessHours: '09:30 AM - 06:30 PM',
        primaryOffice: 'Faridabad',
        socialLinks: {},
        seoDefaults: { title: 'SEO Title', description: 'SEO Description', ogImage: '' },
        isMaintenanceMode: false,
        updatedAt: '2026-11-28T09:00:00.000Z',
      },
    });

    const updateSpy = vi.spyOn(opsApi, 'updateAdminSettings').mockResolvedValue({
      success: false,
      error: 'Website settings were modified by another administrator.',
    });

    render(<AdminSettingsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Save Global Settings/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Save Global Settings/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ expectedUpdatedAt: '2026-11-28T09:00:00.000Z' })
      );
      expect(
        screen.getByText(/Website settings were modified by another administrator/i)
      ).toBeInTheDocument();
    });
  });
});
