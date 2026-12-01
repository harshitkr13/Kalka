import { apiClient, ApiResponse, getApiBaseUrl, resolveApiUrl } from '../api';
import {
  backendAvailabilityCoordinator,
  classifyApiFailure,
  DEFAULT_MAX_API_JSON_BYTES,
  DEFAULT_MUTATION_TIMEOUT_MS,
  fetchJsonWithBoundedTimeout,
} from '../availability/backendAvailability';

export type CareerApplicationStatus =
  | 'RECEIVED'
  | 'UNDER_REVIEW'
  | 'SHORTLISTED'
  | 'INTERVIEW_SCHEDULED'
  | 'SELECTED'
  | 'REJECTED';

export interface PublicApplicationSubmitResult {
  applicationRef: string;
  roleTitle: string;
  status: CareerApplicationStatus;
  submittedAt: string;
}

export interface CareerApplicationListItem {
  _id: string;
  applicationRef: string;
  careerId: string;
  jobTitleSnapshot: string;
  jobSlugSnapshot: string;
  fullName: string;
  email: string;
  status: CareerApplicationStatus;
  archived: boolean;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
  reviewedAt?: string;
}

export interface CareerApplicationNote {
  _id: string;
  content: string;
  author: string;
  createdAt: string;
}

export interface CareerApplicationStatusEvent {
  _id: string;
  fromStatus: CareerApplicationStatus;
  toStatus: CareerApplicationStatus;
  changedBy: string;
  reason?: string;
  reopened?: boolean;
  changedAt: string;
}

export interface CareerApplicationDetail {
  _id: string;
  applicationRef: string;
  careerId?: {
    _id: string;
    title: string;
    slug: string;
    department: string;
    location: string;
    employmentType: string;
    status: string;
  } | string;
  jobTitleSnapshot: string;
  jobSlugSnapshot: string;
  fullName: string;
  email: string;
  phone: string;
  relevantExperience?: string;
  currentLocation?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
  coverNote?: string;
  privacyAcknowledged: boolean;
  privacyAcknowledgedAt: string;
  resume?: {
    provider: string;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    uploadedAt: string;
  };
  status: CareerApplicationStatus;
  notes: CareerApplicationNote[];
  statusHistory: CareerApplicationStatusEvent[];
  reviewedBy?: {
    _id: string;
    name: string;
    email: string;
    role: string;
  };
  reviewedAt?: string;
  archived: boolean;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedApplicationResponse extends ApiResponse<CareerApplicationListItem[]> {
  meta?: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

/**
 * Public multipart/form-data career application submission (with mandatory PDF resume)
 */
export async function submitCareerApplication(
  slug: string,
  formData: FormData
): Promise<ApiResponse<PublicApplicationSubmitResult>> {
  try {
    const base = getApiBaseUrl();
    const { status, parsed, timedOut, networkError } = await fetchJsonWithBoundedTimeout(
      resolveApiUrl(base, `/careers/${encodeURIComponent(slug)}/apply`),
      {
        method: 'POST',
        body: formData,
      },
      DEFAULT_MUTATION_TIMEOUT_MS,
      DEFAULT_MAX_API_JSON_BYTES
    );

    if (timedOut || networkError || status === undefined || !parsed) {
      const msg =
        'Your application request timed out or lost connection before confirmation was received. Your inputs remain intact below without automatic resubmission.';
      if (typeof window !== 'undefined') {
        backendAvailabilityCoordinator.markUnavailable(msg);
      }
      return {
        success: false,
        error: msg,
        errorCode: timedOut ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
        isAvailabilityError: true,
        isOutcomeUnknown: true,
      };
    }

    if (parsed.isHtmlOrNonJson || !parsed.isJson) {
      const msg =
        'Recruitment services are starting up or temporarily unavailable. Please wait a moment and try again.';
      if (typeof window !== 'undefined') {
        backendAvailabilityCoordinator.markUnavailable(msg);
      }
      return {
        success: false,
        statusCode: status,
        error: msg,
        errorCode: 'NON_JSON_RESPONSE',
        isAvailabilityError: true,
        isOutcomeUnknown: status === 502 || status === 504 || status === 200,
      };
    }

    const body = parsed.body as Record<string, any> | null;

    if (status < 200 || status >= 300) {
      const code = body?.error?.code as string | undefined;
      const serverMsg = body?.error?.message as string | undefined;

      if (status === 429 || code === 'RATE_LIMIT_EXCEEDED') {
        return {
          success: false,
          statusCode: status,
          errorCode: 'RATE_LIMIT_EXCEEDED',
          error:
            serverMsg ||
            'Too many application submissions were sent recently. Please wait a few minutes and try again.',
        };
      }
      if (status === 413 || code === 'RESUME_TOO_LARGE') {
        return {
          success: false,
          statusCode: status,
          errorCode: 'RESUME_TOO_LARGE',
          error: serverMsg || 'Resume PDF exceeds the maximum allowed size of 5 MB.',
        };
      }
      if (code === 'CAREER_CLOSED') {
        return {
          success: false,
          statusCode: status,
          errorCode: 'CAREER_CLOSED',
          error:
            serverMsg ||
            'This position is now closed and is no longer accepting applications.',
        };
      }
      if (code === 'DUPLICATE_APPLICATION') {
        return {
          success: false,
          statusCode: status,
          errorCode: 'DUPLICATE_APPLICATION',
          error:
            serverMsg ||
            'An application using this email address has already been submitted for this opening.',
        };
      }

      const category = classifyApiFailure({
        status,
        contentType: parsed.contentType,
        errorCode: code,
      });

      if (category === 'provider_disabled' || code === 'RESUME_STORAGE_UNAVAILABLE') {
        return {
          success: false,
          statusCode: status,
          errorCode: code || 'RESUME_STORAGE_UNAVAILABLE',
          isProviderDisabled: true,
          isAvailabilityError: false,
          error:
            serverMsg ||
            'Career applications are temporarily unavailable while secure document storage is disabled.',
        };
      }

      if (category === 'availability') {
        const msg =
          serverMsg ||
          'Recruitment portal services are starting or temporarily unavailable. Please wait a moment and try again.';
        if (typeof window !== 'undefined') {
          backendAvailabilityCoordinator.markUnavailable(msg);
        }
        return {
          success: false,
          statusCode: status,
          errorCode: code || 'BACKEND_UNAVAILABLE',
          isAvailabilityError: true,
          isOutcomeUnknown: status === 502 || status === 504,
          error: msg,
        };
      }

      let message = serverMsg || `Application could not be submitted (status ${status}).`;
      if (Array.isArray(body?.error?.details) && body.error.details.length > 0) {
        const firstDetail = body.error.details[0];
        if (firstDetail?.message) {
          message = firstDetail.message;
        }
      }

      return { success: false, statusCode: status, errorCode: code, error: message };
    }

    if (body?.success && body?.data) {
      if (typeof window !== 'undefined') {
        backendAvailabilityCoordinator.markReady();
      }
      return { success: true, data: body.data as PublicApplicationSubmitResult };
    }

    return {
      success: false,
      error: 'Unexpected response from the recruitment portal.',
    };
  } catch {
    return {
      success: false,
      error: 'Unable to reach the recruitment portal right now. Please try again shortly.',
      isAvailabilityError: true,
      isOutcomeUnknown: true,
    };
  }
}

/**
 * Admin Recruitment Endpoints (Requires applications:* RBAC permissions)
 */
export async function fetchAdminCareerApplications(params: {
  page?: number;
  limit?: number;
  search?: string;
  careerId?: string;
  status?: string;
  archived?: 'all' | 'active' | 'archived';
  fromDate?: string;
  toDate?: string;
} = {}): Promise<PaginatedApplicationResponse> {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      query.set(k, String(v));
    }
  });
  const qs = query.toString() ? `?${query.toString()}` : '';
  return apiClient<CareerApplicationListItem[]>(
    `/admin/career-applications${qs}`
  ) as Promise<PaginatedApplicationResponse>;
}

export async function fetchAdminCareerApplicationById(
  id: string
): Promise<ApiResponse<CareerApplicationDetail>> {
  return apiClient<CareerApplicationDetail>(`/admin/career-applications/${encodeURIComponent(id)}`);
}

export async function updateAdminCareerApplicationStatus(
  id: string,
  payload: {
    status: CareerApplicationStatus;
    expectedCurrentStatus?: CareerApplicationStatus;
    reason?: string;
    confirmReopen?: boolean;
  }
): Promise<ApiResponse<CareerApplicationDetail>> {
  return apiClient<CareerApplicationDetail>(
    `/admin/career-applications/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function addAdminCareerApplicationNote(
  id: string,
  content: string
): Promise<ApiResponse<CareerApplicationDetail>> {
  return apiClient<CareerApplicationDetail>(
    `/admin/career-applications/${encodeURIComponent(id)}/notes`,
    {
      method: 'POST',
      body: JSON.stringify({ content }),
    }
  );
}

export async function archiveAdminCareerApplication(
  id: string,
  archived: boolean
): Promise<ApiResponse<CareerApplicationDetail>> {
  return apiClient<CareerApplicationDetail>(
    `/admin/career-applications/${encodeURIComponent(id)}/archive`,
    {
      method: 'PATCH',
      body: JSON.stringify({ archived }),
    }
  );
}

export async function deleteAdminCareerApplication(
  id: string
): Promise<ApiResponse<{ deleted: boolean; id: string; applicationRef: string; storageDeleted: boolean }>> {
  return apiClient(`/admin/career-applications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmPermanentDelete: true }),
  });
}

export function getAdminResumeDownloadUrl(id: string): string {
  return resolveApiUrl(getApiBaseUrl(), `/admin/career-applications/${encodeURIComponent(id)}/resume`);
}
