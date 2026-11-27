'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  Sliders,
  Globe,
  Phone,
  Share2,
  AlertCircle,
  CheckCircle2,
  Save,
  ShieldAlert,
  Lock,
} from 'lucide-react';
import { CMSPageHeader } from '@/components/admin/cms/CMSPageHeader';
import { FormField } from '@/components/admin/cms/FormField';
import { MediaSelectorField } from '@/components/admin/media/MediaSelectorField';
import {
  AdminSettingsData,
  fetchAdminSettings,
  updateAdminSettings,
} from '@/lib/api/adminOperations';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

export default function AdminSettingsPage() {
  const { hasPermission } = useAdminAuth();
  const canView = hasPermission('settings:view');
  const canManage = hasPermission('settings:manage');

  const [formState, setFormState] = useState<AdminSettingsData>({
    siteName: '',
    siteTagline: '',
    siteDescription: '',
    contactEmail: '',
    contactPhone: '',
    whatsappNumber: '',
    businessHours: '',
    primaryOffice: '',
    socialLinks: {
      linkedin: '',
      twitter: '',
      instagram: '',
      youtube: '',
      facebook: '',
    },
    seoDefaults: {
      title: '',
      description: '',
      ogImage: '',
    },
    isMaintenanceMode: false,
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminSettings();
      if (res.success && res.data) {
        const d = res.data;
        setFormState({
          siteName: d.siteName || '',
          siteTagline: d.siteTagline || '',
          siteDescription: d.siteDescription || '',
          contactEmail: d.contactEmail || '',
          contactPhone: d.contactPhone || '',
          whatsappNumber: d.whatsappNumber || '',
          businessHours: d.businessHours || '',
          primaryOffice: d.primaryOffice || '',
          socialLinks: {
            linkedin: d.socialLinks?.linkedin || '',
            twitter: d.socialLinks?.twitter || '',
            instagram: d.socialLinks?.instagram || '',
            youtube: d.socialLinks?.youtube || '',
            facebook: d.socialLinks?.facebook || '',
          },
          seoDefaults: {
            title: d.seoDefaults?.title || '',
            description: d.seoDefaults?.description || '',
            ogImage: d.seoDefaults?.ogImage || '',
          },
          isMaintenanceMode: Boolean(d.isMaintenanceMode),
          updatedAt: d.updatedAt,
        });
        setHasUnsavedChanges(false);
      } else {
        setError(res.error || 'Failed to retrieve global website settings.');
      }
    } catch {
      setError('Network error communicating with Website Settings API.');
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  if (!canView) {
    return (
      <div className="p-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm">
        Access Denied: Global Website Settings require <code>settings:view</code> (SUPER_ADMIN only).
      </div>
    );
  }

  const updateTop = <K extends keyof AdminSettingsData>(key: K, value: AdminSettingsData[K]) => {
    setFormState((prev) => ({ ...prev, [key]: value }));
    setHasUnsavedChanges(true);
    setSuccessMsg(null);
  };

  const updateSocial = (
    platform: 'linkedin' | 'twitter' | 'instagram' | 'youtube' | 'facebook',
    value: string
  ) => {
    setFormState((prev) => ({
      ...prev,
      socialLinks: { ...prev.socialLinks, [platform]: value },
    }));
    setHasUnsavedChanges(true);
    setSuccessMsg(null);
  };

  const updateSeo = (field: 'title' | 'description' | 'ogImage', value: string) => {
    setFormState((prev) => ({
      ...prev,
      seoDefaults: { ...prev.seoDefaults, [field]: value },
    }));
    setHasUnsavedChanges(true);
    setSuccessMsg(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || saving) return;

    setError(null);
    setSuccessMsg(null);
    setSaving(true);
    try {
      const payload = {
        siteName: formState.siteName.trim(),
        siteTagline: formState.siteTagline.trim(),
        siteDescription: formState.siteDescription?.trim() ?? '',
        contactEmail: formState.contactEmail.trim(),
        contactPhone: formState.contactPhone.trim(),
        whatsappNumber: formState.whatsappNumber?.trim() ?? '',
        businessHours: formState.businessHours?.trim() ?? '',
        primaryOffice: formState.primaryOffice.trim(),
        socialLinks: {
          linkedin: formState.socialLinks.linkedin?.trim() ?? '',
          twitter: formState.socialLinks.twitter?.trim() ?? '',
          instagram: formState.socialLinks.instagram?.trim() ?? '',
          youtube: formState.socialLinks.youtube?.trim() ?? '',
          facebook: formState.socialLinks.facebook?.trim() ?? '',
        },
        seoDefaults: {
          title: formState.seoDefaults.title.trim(),
          description: formState.seoDefaults.description.trim(),
          ogImage: formState.seoDefaults.ogImage?.trim() ?? '',
        },
        isMaintenanceMode: formState.isMaintenanceMode,
        expectedUpdatedAt: formState.updatedAt,
      };

      const res = await updateAdminSettings(payload);
      if (res.success && res.data) {
        setFormState((prev) => ({
          ...prev,
          updatedAt: res.data?.updatedAt || prev.updatedAt,
        }));
        setHasUnsavedChanges(false);
        setSuccessMsg('Global website settings saved cleanly and synchronized with public surfaces.');
      } else {
        setError(res.error || 'Failed to save global website settings.');
      }
    } catch {
      setError('A network error occurred while saving website settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <CMSPageHeader
        title="Global Website Settings"
        description="Manage approved company identity, public contact channels, social links, and default SEO metadata. Secrets and infrastructure keys stay outside CMS."
        secondaryAction={
          hasUnsavedChanges && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono bg-amber-500/15 text-amber-300 border border-amber-500/30">
              Unsaved Changes
            </span>
          )
        }
      />

      {/* Infrastructure Governance Notice */}
      <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 flex items-start gap-3 text-xs text-slate-300">
        <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-white">Editorial Scope &amp; Secret Isolation Enforced</p>
          <p className="text-slate-400">
            Changing the public display email or contact channels does not alter backend Resend sender identities,
            HR/Lead notification recipients, OAuth allowlists, storage provider locks, or MongoDB secrets.
          </p>
        </div>
      </div>

      {!canManage && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400" />
          <span>Read-only preview: modifying global settings requires SUPER_ADMIN (`settings:manage`).</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-xs font-mono text-slate-400">
          Loading global website configuration...
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {/* 1. General Identity */}
          <div className="p-6 sm:p-8 rounded-xl bg-slate-900/70 border border-slate-800 space-y-5">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Sliders className="w-4 h-4 text-amber-400" />
              <h2 className="font-serif font-bold text-lg text-white">General Company Identity</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Company Display Name" required>
                <input
                  type="text"
                  disabled={!canManage}
                  value={formState.siteName}
                  onChange={(e) => updateTop('siteName', e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
                />
              </FormField>

              <FormField label="Corporate Tagline" required>
                <input
                  type="text"
                  disabled={!canManage}
                  value={formState.siteTagline}
                  onChange={(e) => updateTop('siteTagline', e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
                />
              </FormField>
            </div>

            <FormField label="Corporate Footer / Overview Summary">
              <textarea
                rows={3}
                disabled={!canManage}
                value={formState.siteDescription || ''}
                onChange={(e) => updateTop('siteDescription', e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
              />
            </FormField>
          </div>

          {/* 2. Contact & Hours */}
          <div className="p-6 sm:p-8 rounded-xl bg-slate-900/70 border border-slate-800 space-y-5">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Phone className="w-4 h-4 text-amber-400" />
              <h2 className="font-serif font-bold text-lg text-white">Public Contact &amp; Hours</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Public Business Email" required>
                <input
                  type="email"
                  disabled={!canManage}
                  value={formState.contactEmail}
                  onChange={(e) => updateTop('contactEmail', e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
                />
              </FormField>

              <FormField label="Public Telephone Numbers" required>
                <input
                  type="text"
                  disabled={!canManage}
                  value={formState.contactPhone}
                  onChange={(e) => updateTop('contactPhone', e.target.value)}
                  placeholder="+91 87450 01570 / +91 76830 15257"
                  className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
                />
              </FormField>

              <FormField label="WhatsApp Desk Number" description="Leave blank to fall back cleanly.">
                <input
                  type="text"
                  disabled={!canManage}
                  value={formState.whatsappNumber || ''}
                  onChange={(e) => updateTop('whatsappNumber', e.target.value)}
                  placeholder="+91 87450 01570"
                  className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
                />
              </FormField>

              <FormField label="Business Hours">
                <input
                  type="text"
                  disabled={!canManage}
                  value={formState.businessHours || ''}
                  onChange={(e) => updateTop('businessHours', e.target.value)}
                  placeholder="09:30 AM – 06:30 PM IST"
                  className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
                />
              </FormField>
            </div>

            <FormField label="Primary Office Locality Display">
              <input
                type="text"
                disabled={!canManage}
                value={formState.primaryOffice}
                onChange={(e) => updateTop('primaryOffice', e.target.value)}
                placeholder="Faridabad, Haryana 121003"
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
              />
            </FormField>
          </div>

          {/* 3. Verified Social Channels */}
          <div className="p-6 sm:p-8 rounded-xl bg-slate-900/70 border border-slate-800 space-y-5">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Share2 className="w-4 h-4 text-amber-400" />
              <h2 className="font-serif font-bold text-lg text-white">Verified Social Channels</h2>
            </div>
            <p className="text-xs text-slate-400">
              Empty fields are hidden automatically on the public Footer and Contact page. Only verified https:// links on official platforms are accepted.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(['linkedin', 'twitter', 'instagram', 'youtube', 'facebook'] as const).map((plat) => (
                <FormField key={plat} label={`${plat.toUpperCase()} Profile URL`}>
                  <input
                    type="url"
                    disabled={!canManage}
                    value={formState.socialLinks[plat] || ''}
                    onChange={(e) => updateSocial(plat, e.target.value)}
                    placeholder={`https://${plat === 'twitter' ? 'x.com' : `${plat}.com`}/...`}
                    className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white placeholder-slate-600 focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
                  />
                </FormField>
              ))}
            </div>
          </div>

          {/* 4. SEO Defaults & OG Image */}
          <div className="p-6 sm:p-8 rounded-xl bg-slate-900/70 border border-slate-800 space-y-5">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Globe className="w-4 h-4 text-amber-400" />
              <h2 className="font-serif font-bold text-lg text-white">SEO Defaults &amp; Open Graph</h2>
            </div>

            <FormField label="Default Browser / Open Graph Title" required>
              <input
                type="text"
                disabled={!canManage}
                value={formState.seoDefaults.title}
                onChange={(e) => updateSeo('title', e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
              />
            </FormField>

            <FormField label="Default Meta Description" required>
              <textarea
                rows={3}
                disabled={!canManage}
                value={formState.seoDefaults.description}
                onChange={(e) => updateSeo('description', e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500/50 disabled:opacity-60"
              />
            </FormField>

            <MediaSelectorField
              label="Default Open Graph Share Image (Optional)"
              value={formState.seoDefaults.ogImage || ''}
              onChange={(url) => updateSeo('ogImage', url)}
              defaultCategory="brand"
              description="Approved social preview image (/assets/social/og-default.jpg or active Media Library asset)."
            />
          </div>

          {canManage && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs shadow transition-all disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving Website Settings...' : 'Save Global Settings'}</span>
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
