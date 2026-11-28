import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminDashboardPage from '@/app/admin/page';
import * as opsApi from '@/lib/api/adminOperations';

vi.mock('@/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({
    user: {
      id: 'u1',
      name: 'Principal Admin',
      email: 'admin@kalka.co',
      role: 'SUPER_ADMIN',
      permissions: ['content:view', 'leads:view', 'users:view'],
    },
    systemHealth: { status: 'healthy', database: 'connected', environment: 'test', uptime: 3600 },
  }),
}));

describe('AdminDashboardPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('distinguishes unavailable metrics from real zeros and only links safe /admin/ recent updates', async () => {
    vi.spyOn(opsApi, 'fetchDashboardOverview').mockResolvedValue({
      success: true,
      data: {
        role: 'SUPER_ADMIN',
        metrics: {
          news: { published: 0, draft: 1, total: 1 },
          offices: { unavailable: true },
          leads: { newCount: 2, urgentOpen: 1, activeTotal: 4 },
        },
        recentUpdates: [
          {
            module: 'news',
            id: 'n1',
            title: 'Authorized News Item',
            status: 'published',
            updatedAt: '2026-11-28T10:00:00.000Z',
            href: '/admin/news/n1/edit',
          },
          {
            module: 'external',
            id: 'x1',
            title: 'Unsafe Non-Admin Href Item',
            status: 'draft',
            updatedAt: '2026-11-28T10:00:00.000Z',
            href: '//evil.example/phish',
          },
        ],
      },
    });

    render(<AdminDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText('Company News')).toBeInTheDocument();
    });

    expect(screen.getByText('Office Locations')).toBeInTheDocument();
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();

    const safeLink = screen.getByRole('link', { name: /Authorized News Item/i });
    expect(safeLink).toHaveAttribute('href', '/admin/news/n1/edit');

    expect(screen.getByText('Unsafe Non-Admin Href Item')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Unsafe Non-Admin Href Item/i })).not.toBeInTheDocument();
  });
});
