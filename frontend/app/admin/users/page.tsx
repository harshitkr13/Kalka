'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  Users,
  Search,
  AlertCircle,
  ShieldCheck,
  CheckCircle2,
  Lock,
} from 'lucide-react';
import { CMSPageHeader } from '@/components/admin/cms/CMSPageHeader';
import { ContentTable, Column } from '@/components/admin/cms/ContentTable';
import {
  AdminUserDirectoryItem,
  AdminUserRole,
  fetchAdminUsers,
  updateAdminUserAccount,
} from '@/lib/api/adminOperations';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

const ALL_ROLES: AdminUserRole[] = [
  'SUPER_ADMIN',
  'CONTENT_MANAGER',
  'EDITOR',
  'LEAD_MANAGER',
  'HR_MANAGER',
];

export default function AdminUsersPage() {
  const { user: currentUser, hasPermission } = useAdminAuth();
  const canView = hasPermission('users:view');
  const canManage = hasPermission('users:manage');

  const [users, setUsers] = useState<AdminUserDirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [activeFilter, setActiveFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const loadUsers = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminUsers({
        page,
        limit: 20,
        search: search.trim() || undefined,
        role: roleFilter !== 'all' ? roleFilter : undefined,
        active: activeFilter !== 'all' ? activeFilter : undefined,
      });

      if (res.success && Array.isArray(res.data)) {
        setUsers(res.data);
        if (res.meta) {
          setTotal(res.meta.total);
          setTotalPages(Math.max(1, res.meta.totalPages));
        } else {
          setTotal(res.data.length);
          setTotalPages(1);
        }
      } else {
        setError(res.error || 'Failed to load administrator accounts.');
      }
    } catch {
      setError('Network error communicating with Admin Users directory.');
    } finally {
      setLoading(false);
    }
  }, [canView, page, search, roleFilter, activeFilter]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  if (!canView) {
    return (
      <div className="p-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm">
        Access Denied: Administrator Governance requires <code>users:view</code> (SUPER_ADMIN only).
      </div>
    );
  }

  const handleRoleChange = async (account: AdminUserDirectoryItem, nextRole: AdminUserRole) => {
    if (!canManage || mutatingId) return;
    setError(null);
    setFeedback(null);
    setMutatingId(account._id);
    try {
      const res = await updateAdminUserAccount(account._id, { role: nextRole });
      if (res.success && res.data) {
        setUsers((prev) => prev.map((u) => (u._id === account._id ? res.data! : u)));
        setFeedback(`Updated role for ${account.name} to ${nextRole}.`);
      } else {
        setError(res.error || 'Unable to update administrator role.');
      }
    } catch {
      setError('Network error while updating administrator role.');
    } finally {
      setMutatingId(null);
    }
  };

  const handleActiveToggle = async (account: AdminUserDirectoryItem) => {
    if (!canManage || mutatingId) return;
    const nextActive = !account.active;
    if (
      !nextActive &&
      !confirm(
        `Deactivate ${account.name} (${account.email})? Deactivated accounts are blocked on next API call and future Google OAuth logins.`
      )
    ) {
      return;
    }

    setError(null);
    setFeedback(null);
    setMutatingId(account._id);
    try {
      const res = await updateAdminUserAccount(account._id, { active: nextActive });
      if (res.success && res.data) {
        setUsers((prev) => prev.map((u) => (u._id === account._id ? res.data! : u)));
        setFeedback(
          `${account.name} has been ${nextActive ? 'reactivated' : 'deactivated'}.`
        );
      } else {
        setError(res.error || 'Unable to change administrator active status.');
      }
    } catch {
      setError('Network error updating administrator status.');
    } finally {
      setMutatingId(null);
    }
  };

  const columns: Column<AdminUserDirectoryItem>[] = [
    {
      key: 'account',
      header: 'Administrator Account',
      render: (acc) => {
        const isSelf = currentUser?.id === acc._id || currentUser?.email === acc.email;
        return (
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-white text-sm">{acc.name}</span>
              {isSelf && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-mono">
                  Current Session
                </span>
              )}
            </div>
            <p className="text-xs font-mono text-slate-400">{acc.email}</p>
          </div>
        );
      },
    },
    {
      key: 'role',
      header: 'Assigned Role',
      render: (acc) => {
        const isSelf = currentUser?.id === acc._id || currentUser?.email === acc.email;
        const isLockedSuperAdmin = acc.role === 'SUPER_ADMIN';
        return (
          <select
            aria-label={`Role for ${acc.name}`}
            value={acc.role}
            disabled={!canManage || isSelf || isLockedSuperAdmin || mutatingId === acc._id}
            title={
              isLockedSuperAdmin
                ? 'Demoting SUPER_ADMIN via web API is disabled to prevent concurrent multi-instance lockout'
                : undefined
            }
            onChange={(e) => handleRoleChange(acc, e.target.value as AdminUserRole)}
            className="px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono text-slate-100 focus:border-amber-500 focus:outline-none disabled:opacity-50"
          >
            {ALL_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        );
      },
    },
    {
      key: 'status',
      header: 'Account Status',
      render: (acc) => (
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono border ${
            acc.active
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
              : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
          }`}
        >
          {acc.active ? 'Active' : 'Deactivated'}
        </span>
      ),
    },
    {
      key: 'lastLoginAt',
      header: 'Last Google Sign-In',
      render: (acc) => (
        <span className="text-xs font-mono text-slate-400">
          {acc.lastLoginAt ? new Date(acc.lastLoginAt).toLocaleDateString('en-GB') : '—'}
        </span>
      ),
    },
    {
      key: 'governance',
      header: 'Governance',
      className: 'text-right',
      render: (acc) => {
        const isSelf = currentUser?.id === acc._id || currentUser?.email === acc.email;
        const isLockedSuperAdmin = acc.role === 'SUPER_ADMIN' && acc.active;
        return (
          <button
            type="button"
            disabled={!canManage || isSelf || isLockedSuperAdmin || mutatingId === acc._id}
            onClick={() => handleActiveToggle(acc)}
            title={
              isSelf
                ? 'Cannot deactivate your own active session account'
                : isLockedSuperAdmin
                ? 'Deactivating SUPER_ADMIN via web API is disabled; manage SUPER_ADMIN revocation via database governance'
                : acc.active
                ? 'Deactivate administrator'
                : 'Reactivate administrator'
            }
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              acc.active
                ? 'border-rose-900/60 bg-rose-950/30 text-rose-300 hover:bg-rose-950/60'
                : 'border-emerald-800/60 bg-emerald-950/30 text-emerald-300 hover:bg-emerald-950/60'
            }`}
          >
            {acc.active ? 'Deactivate' : 'Activate'}
          </button>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <CMSPageHeader
        title="Administrator Directory & Governance"
        description="View Google OAuth-provisioned administrative accounts, assign roles cleanly, and deactivate access without modifying OAuth allowlists."
      />

      <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 flex items-start gap-3 text-xs text-slate-300">
        <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-white">Allowlist &amp; Concurrent SUPER_ADMIN Protection Active</p>
          <p className="text-slate-400">
            New accounts can only be provisioned via Google OAuth for emails in backend <code>ADMIN_ALLOWED_EMAILS</code>.
            Self-demotion and self-deactivation are blocked, and demoting or deactivating active <code>SUPER_ADMIN</code> accounts is disabled at the web API level to guarantee multi-instance availability.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search administrator name or email..."
            className="w-full pl-9 pr-4 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
          />
        </div>

        <select
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
        >
          <option value="all">All Roles</option>
          {ALL_ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        <select
          value={activeFilter}
          onChange={(e) => {
            setActiveFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
        >
          <option value="all">All Statuses</option>
          <option value="true">Active Only</option>
          <option value="false">Deactivated Only</option>
        </select>
      </div>

      <ContentTable
        columns={columns}
        data={users}
        loading={loading}
        emptyTitle="No administrators found"
        emptyDescription="No administrator accounts match the current filter."
        page={page}
        totalPages={totalPages}
        total={total}
        onPageChange={setPage}
      />

      <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500">
        <Users className="w-3.5 h-3.5" />
        <span>Google OAuth session checks validate live account status and role on every API request.</span>
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500/70 ml-1" />
      </div>
    </div>
  );
}
