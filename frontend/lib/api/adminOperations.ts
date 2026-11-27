import { apiClient, ApiResponse } from '../api';

export interface AdminNewsItem {
  _id: string;
  title: string;
  slug: string;
  summary: string;
  content: string;
  category: string;
  source?: string;
  externalUrl?: string;
  coverImage?: string;
  featured: boolean;
  status: 'published' | 'draft' | 'archived';
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSettingsData {
  _id?: string;
  siteName: string;
  siteTagline: string;
  siteDescription?: string;
  contactEmail: string;
  contactPhone: string;
  whatsappNumber?: string;
  businessHours?: string;
  primaryOffice: string;
  socialLinks: {
    linkedin?: string;
    twitter?: string;
    instagram?: string;
    youtube?: string;
    facebook?: string;
  };
  seoDefaults: {
    title: string;
    description: string;
    ogImage?: string;
  };
  isMaintenanceMode: boolean;
  updatedAt?: string;
}

export interface AdminOfficeItem {
  _id: string;
  name: string;
  city: string;
  state?: string;
  postalCode?: string;
  country: string;
  address: string;
  phone?: string;
  email?: string;
  businessHours?: string;
  mapUrl?: string;
  isHeadquarters: boolean;
  displayOrder: number;
  status: 'published' | 'draft' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export type AdminUserRole =
  | 'SUPER_ADMIN'
  | 'CONTENT_MANAGER'
  | 'EDITOR'
  | 'LEAD_MANAGER'
  | 'HR_MANAGER';

export interface AdminUserDirectoryItem {
  _id: string;
  name: string;
  email: string;
  avatar?: string;
  role: AdminUserRole;
  active: boolean;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardCountPair {
  total?: number | null;
  published?: number | null;
  draft?: number | null;
  active?: number | null;
  attentionNeeded?: number | null;
  activeTotal?: number | null;
  newCount?: number | null;
  receivedCount?: number | null;
  urgentOpen?: number | null;
  archivedTotal?: number | null;
  unavailable?: boolean;
}

export interface DashboardRecentUpdate {
  module: string;
  id: string;
  title: string;
  status: string;
  updatedAt: string;
  href: string;
}

export interface DashboardOverviewData {
  role: string;
  metrics: {
    content?: {
      services: DashboardCountPair;
      industries: DashboardCountPair;
      caseStudies: DashboardCountPair;
      insights: DashboardCountPair;
      clients: DashboardCountPair;
      team: DashboardCountPair;
      awards: DashboardCountPair;
    };
    news?: DashboardCountPair;
    mediaLibrary?: DashboardCountPair;
    offices?: DashboardCountPair;
    leads?: DashboardCountPair;
    careers?: DashboardCountPair;
    applications?: DashboardCountPair;
    users?: DashboardCountPair;
  };
  recentUpdates: DashboardRecentUpdate[];
}

export async function fetchDashboardOverview(): Promise<ApiResponse<DashboardOverviewData>> {
  return apiClient<DashboardOverviewData>('/admin/dashboard');
}

export async function fetchAdminSettings(): Promise<ApiResponse<AdminSettingsData>> {
  return apiClient<AdminSettingsData>('/admin/settings');
}

export async function updateAdminSettings(
  payload: Partial<AdminSettingsData> & { expectedUpdatedAt?: string }
): Promise<ApiResponse<AdminSettingsData>> {
  return apiClient<AdminSettingsData>('/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminUsers(params: {
  page?: number;
  limit?: number;
  search?: string;
  role?: string;
  active?: string;
} = {}): Promise<ApiResponse<AdminUserDirectoryItem[]> & { meta?: { total: number; page: number; limit: number; totalPages: number } }> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') {
      qs.set(k, String(v));
    }
  });
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiClient<AdminUserDirectoryItem[]>(`/admin/users${suffix}`) as Promise<
    ApiResponse<AdminUserDirectoryItem[]> & {
      meta?: { total: number; page: number; limit: number; totalPages: number };
    }
  >;
}

export async function updateAdminUserAccount(
  id: string,
  payload: { role?: AdminUserRole; active?: boolean }
): Promise<ApiResponse<AdminUserDirectoryItem>> {
  return apiClient<AdminUserDirectoryItem>(`/admin/users/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}
