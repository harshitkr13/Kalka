'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AdminAuthProvider, useAdminAuth } from '@/contexts/AdminAuthContext';
import { AdminShell } from '@/components/admin/AdminShell';
import { AdminLoadingSkeleton } from '@/components/admin/AdminLoadingSkeleton';
import { BackendConnectionBanner } from '@/components/ui/BackendConnectionBanner';

function AdminContentGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, loading, authStatus } = useAdminAuth();

  // If on the login gateway, render directly without the authenticated shell
  if (pathname === '/admin/login') {
    return <>{children}</>;
  }

  // If loading session, render inside AdminShell with polished loading skeleton
  if (loading) {
    return (
      <AdminShell>
        <AdminLoadingSkeleton />
      </AdminShell>
    );
  }

  // If backend is warming up / unreachable, preserve route & show recovery banner instead of redirecting to login
  if (!user && authStatus === 'unavailable') {
    return (
      <AdminShell>
        <div className="max-w-2xl mx-auto py-12 space-y-5">
          <BackendConnectionBanner
            variant="admin"
            title="Connecting to administrative services"
            description="Our server is starting or temporarily unreachable. Your administrative workspace will verify automatically once backend services respond."
          />
          <div className="text-center">
            <Link
              href="/admin/login"
              className="inline-flex items-center justify-center px-4 min-h-[44px] rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-300 transition-colors"
            >
              Return to Sign-In Gateway
            </Link>
          </div>
        </div>
      </AdminShell>
    );
  }

  // If confirmed unauthenticated, context redirects cleanly to /admin/login
  if (!user) {
    return (
      <AdminShell>
        <AdminLoadingSkeleton />
      </AdminShell>
    );
  }

  // Authenticated user: show optional non-blocking availability strip if backend drops mid-session
  return (
    <AdminShell>
      <BackendConnectionBanner variant="admin" hideWhenHealthy className="mb-6" />
      {children}
    </AdminShell>
  );
}

export default function AdminRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AdminAuthProvider>
      <AdminContentGuard>{children}</AdminContentGuard>
    </AdminAuthProvider>
  );
}
