import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminUsersPage from '@/app/admin/users/page';
import AdminLeadDetailPage from '@/app/admin/leads/[id]/page';
import * as opsApi from '@/lib/api/adminOperations';
import * as leadsApi from '@/lib/api/leads';

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'lead-1' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock('@/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({
    user: {
      id: 'self-admin',
      name: 'Self Admin',
      email: 'self@kalka.co',
      role: 'SUPER_ADMIN',
      permissions: ['users:view', 'users:manage', 'leads:manage', 'leads:delete'],
    },
    hasPermission: () => true,
  }),
}));

describe('AdminUsersPage & AdminLeadDetailPage Governance', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('AdminUsersPage locks active SUPER_ADMIN deactivation while permitting regular user toggles', async () => {
    vi.spyOn(opsApi, 'fetchAdminUsers').mockResolvedValue({
      success: true,
      data: [
        {
          _id: 'u-super',
          name: 'Founder Admin',
          email: 'founder@kalka.co',
          role: 'SUPER_ADMIN',
          active: true,
          createdAt: '2026-11-28T08:00:00.000Z',
          updatedAt: '2026-11-28T08:00:00.000Z',
        },
        {
          _id: 'u-editor',
          name: 'Staff Editor',
          email: 'editor@kalka.co',
          role: 'EDITOR',
          active: true,
          createdAt: '2026-11-28T08:00:00.000Z',
          updatedAt: '2026-11-28T08:00:00.000Z',
        },
      ],
      meta: { total: 2, page: 1, limit: 20, totalPages: 1 },
    });

    render(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Founder Admin')).toBeInTheDocument();
    });

    const deactivateButtons = screen.getAllByRole('button', { name: /Deactivate/i });
    expect(deactivateButtons).toHaveLength(2);
    expect(deactivateButtons[0]).toBeDisabled();
    expect(deactivateButtons[1]).toBeEnabled();
  });

  it('AdminLeadDetailPage displays archived read-only notice and stale assignee warning', async () => {
    vi.spyOn(leadsApi, 'fetchAdminLeadById').mockResolvedValue({
      success: true,
      data: {
        _id: 'lead-1',
        fullName: 'Vikram Sethi',
        email: 'vikram@corp.in',
        phone: '+919876543210',
        company: 'Corp India',
        enquiryType: 'GENERAL',
        urgency: 'standard',
        message: 'Press consultation inquiry.',
        source: 'CONTACT_FORM',
        status: 'QUALIFIED',
        priority: 'HIGH',
        isArchived: true,
        assignedTo: {
          _id: 'u-old',
          name: 'Former Manager',
          email: 'former@kalka.co',
          role: 'LEAD_MANAGER',
          active: false,
        },
        notes: [],
        consent: true,
        createdAt: '2026-11-28T08:00:00.000Z',
        updatedAt: '2026-11-28T09:00:00.000Z',
      },
    });
    vi.spyOn(leadsApi, 'fetchLeadAssignees').mockResolvedValue({ success: true, data: [] });

    render(<AdminLeadDetailPage />);

    await waitFor(() => {
      expect(screen.getByText(/This lead is archived and read-only/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Current assignee \(Former Manager\) is inactive/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Restore Active/i })).toBeEnabled();
  });
});
