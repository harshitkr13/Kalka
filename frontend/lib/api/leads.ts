/**
 * Leads & Inquiries API Client
 * 
 * Provides typed methods for:
 * 1. Public contact & service enquiry submissions
 * 2. Admin lead management, status updates, and note logging
 */
import { getApiBaseUrl, resolveApiUrl } from '../api';
import {
  backendAvailabilityCoordinator,
  classifyApiFailure,
  DEFAULT_MAX_API_JSON_BYTES,
  DEFAULT_MUTATION_TIMEOUT_MS,
  fetchJsonWithBoundedTimeout,
} from '../availability/backendAvailability';

export interface PublicContactPayload {
  fullName: string;
  email: string;
  phone: string;
  whatsapp?: string;
  company: string;
  designation?: string;
  enquiryType?: string;
  service?: string;
  serviceSlug?: string;
  industry?: string;
  urgency?: 'standard' | 'priority' | 'crisis';
  message: string;
  source?: 'CONTACT_FORM' | 'SERVICE_ENQUIRY' | 'WHATSAPP' | 'EMAIL_CTA' | 'OTHER';
  sourcePage?: string;
  consent?: boolean;
  hp_company_sec?: string; // Honeypot trap
}

export interface PublicContactResponse {
  reference: string;
  status: string;
  fullName?: string;
  company?: string;
  enquiryType?: string;
  duplicate?: boolean;
}

export interface LeadNote {
  _id: string;
  author: string;
  authorId?: string;
  content: string;
  createdAt: string;
}

export interface LeadItem {
  _id: string;
  fullName: string;
  email: string;
  phone: string;
  whatsapp?: string;
  company: string;
  designation?: string;
  enquiryType: 'GENERAL' | 'SERVICE' | 'MEDIA' | 'PARTNERSHIP' | 'CAREERS' | 'OTHER';
  service?: string;
  serviceSlug?: string;
  industry?: string;
  urgency: 'standard' | 'priority' | 'crisis';
  message: string;
  source: 'CONTACT_FORM' | 'SERVICE_ENQUIRY' | 'WHATSAPP' | 'EMAIL_CTA' | 'OTHER';
  sourcePage?: string;
  status: 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'PROPOSAL' | 'WON' | 'LOST' | 'CLOSED';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  assignedTo?: {
    _id: string;
    name: string;
    email: string;
    role: string;
    active?: boolean;
    avatar?: string;
  };
  notes: LeadNote[];
  consent: boolean;
  lastContactedAt?: string;
  closedAt?: string;
  isArchived?: boolean;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeadAssigneeOption {
  _id: string;
  name: string;
  role: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
  statusCode?: number;
  errorCode?: string;
  isAvailabilityError?: boolean;
  isOutcomeUnknown?: boolean;
  details?: Array<{ field: string; message: string }>;
  meta?: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

/**
 * Public Contact Submission
 */
export async function submitPublicContact(
  payload: PublicContactPayload
): Promise<ApiResponse<PublicContactResponse>> {
  try {
    const base = getApiBaseUrl();
    const { status, parsed, timedOut, networkError } = await fetchJsonWithBoundedTimeout(
      resolveApiUrl(base, '/contact'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      },
      DEFAULT_MUTATION_TIMEOUT_MS,
      DEFAULT_MAX_API_JSON_BYTES
    );

    if (timedOut || networkError || status === undefined || !parsed) {
      const msg =
        'We lost connection or timed out before receiving confirmation. Your message was not resent automatically and your details remain preserved below—please confirm before resending or contact our desk directly.';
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
        'Our server is starting up and could not confirm receipt. Your entered details remain preserved below.';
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
      const errorObj =
        body?.error && typeof body.error === 'object' ? (body.error as Record<string, any>) : null;
      const code = typeof errorObj?.code === 'string' ? errorObj.code : undefined;

      if (status === 429) {
        return {
          success: false,
          statusCode: status,
          error:
            'Rate limit reached. Too many inquiries submitted from this connection. Please try again shortly or contact us directly via telephone.',
          errorCode: 'RATE_LIMIT_EXCEEDED',
        };
      }
      if (status === 502 || status === 504) {
        const msg =
          'Gateway timeout occurred while transmitting your brief. Because submission status is uncertain, we preserved your inputs without automatically resending.';
        if (typeof window !== 'undefined') {
          backendAvailabilityCoordinator.markUnavailable(msg);
        }
        return {
          success: false,
          statusCode: status,
          error: msg,
          errorCode: 'GATEWAY_UNAVAILABLE',
          isAvailabilityError: true,
          isOutcomeUnknown: true,
        };
      }

      const category = classifyApiFailure({
        status,
        contentType: parsed.contentType,
        errorCode: code,
      });

      if (status === 503 && category === 'availability') {
        const msg =
          'Our server is starting or temporarily unavailable. Your inquiry details remain preserved below.';
        if (typeof window !== 'undefined') {
          backendAvailabilityCoordinator.markUnavailable(msg);
        }
        return {
          success: false,
          statusCode: status,
          error: msg,
          errorCode: code || 'DATABASE_UNAVAILABLE',
          isAvailabilityError: true,
          isOutcomeUnknown: false,
        };
      }

      return {
        success: false,
        statusCode: status,
        error:
          (typeof errorObj?.message === 'string' && errorObj.message) ||
          'Failed to submit inquiry. Please verify the form and try again.',
        errorCode: code || 'SUBMISSION_ERROR',
        isAvailabilityError: category === 'availability',
        details: errorObj?.details,
      };
    }

    if (typeof window !== 'undefined') {
      backendAvailabilityCoordinator.markReady();
    }

    return {
      success: true,
      data: body?.data as PublicContactResponse,
      message: typeof body?.message === 'string' ? body.message : undefined,
    };
  } catch {
    const msg =
      'Network connection failed while transmitting inquiry. Because delivery status is unknown, your inputs are preserved below without automatic resubmission.';
    if (typeof window !== 'undefined') {
      backendAvailabilityCoordinator.markUnavailable(msg);
    }
    return {
      success: false,
      error: msg,
      errorCode: 'NETWORK_ERROR',
      isAvailabilityError: true,
      isOutcomeUnknown: true,
    };
  }
}

/**
 * Admin: Fetch paginated leads list
 */
export async function fetchAdminLeads(params?: {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  archived?: 'active' | 'archived' | 'all';
  enquiryType?: string;
  priority?: string;
  serviceSlug?: string;
  sort?: string;
  order?: 'asc' | 'desc';
}): Promise<ApiResponse<LeadItem[]>> {
  try {
    const base = getApiBaseUrl();
    const searchParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
          searchParams.append(key, String(val));
        }
      });
    }

    const queryString = searchParams.toString();
    const endpoint = queryString ? `/admin/leads?${queryString}` : '/admin/leads';
    const targetUrl = resolveApiUrl(base, endpoint);

    const res = await fetch(targetUrl, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });

    const body = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        success: false,
        error: body?.error?.message || `HTTP Error ${res.status}`,
        errorCode: body?.error?.code,
      };
    }

    return {
      success: true,
      data: body.data,
      meta: body.meta,
      message: body.message,
    };
  } catch {
    return {
      success: false,
      error: 'Network error occurred while fetching leads',
      errorCode: 'NETWORK_ERROR',
    };
  }
}

/**
 * Admin: Fetch single lead by ID
 */
export async function fetchAdminLeadById(id: string): Promise<ApiResponse<LeadItem>> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(resolveApiUrl(base, `/admin/leads/${id}`), {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });

    const body = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        success: false,
        error: body?.error?.message || `HTTP Error ${res.status}`,
        errorCode: body?.error?.code,
      };
    }

    return {
      success: true,
      data: body.data,
      message: body.message,
    };
  } catch {
    return {
      success: false,
      error: 'Network error occurred while retrieving lead profile',
      errorCode: 'NETWORK_ERROR',
    };
  }
}

/**
 * Admin: Update lead status or priority
 */
export async function updateAdminLead(
  id: string,
  updates: {
    status?: string;
    priority?: string;
    assignedTo?: string | null;
  }
): Promise<ApiResponse<LeadItem>> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(resolveApiUrl(base, `/admin/leads/${id}`), {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });

    const body = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        success: false,
        error: body?.error?.message || `HTTP Error ${res.status}`,
        errorCode: body?.error?.code,
      };
    }

    return {
      success: true,
      data: body.data,
      message: body.message,
    };
  } catch {
    return {
      success: false,
      error: 'Network error occurred while updating lead',
      errorCode: 'NETWORK_ERROR',
    };
  }
}

/**
 * Admin: Update lead status
 */
export async function updateAdminLeadStatus(
  id: string,
  status: string
): Promise<ApiResponse<LeadItem>> {
  return updateAdminLead(id, { status });
}

export async function updateAdminLeadAssignment(
  id: string,
  assignedTo: string | null
): Promise<ApiResponse<LeadItem>> {
  return updateAdminLead(id, { assignedTo });
}

export async function fetchLeadAssignees(): Promise<ApiResponse<LeadAssigneeOption[]>> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(resolveApiUrl(base, '/admin/leads/assignees'), {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });

    const body = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        success: false,
        error: body?.error?.message || `HTTP Error ${res.status}`,
        errorCode: body?.error?.code,
      };
    }

    return {
      success: true,
      data: Array.isArray(body?.data) ? body.data : [],
      message: body?.message,
    };
  } catch {
    return {
      success: false,
      error: 'Network error occurred while fetching eligible assignees',
      errorCode: 'NETWORK_ERROR',
    };
  }
}

export async function archiveAdminLead(
  id: string,
  archived: boolean
): Promise<ApiResponse<LeadItem>> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(resolveApiUrl(base, `/admin/leads/${id}/archive`), {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ archived }),
    });

    const body = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        success: false,
        error: body?.error?.message || `HTTP Error ${res.status}`,
        errorCode: body?.error?.code,
      };
    }

    return {
      success: true,
      data: body.data,
      message: body.message,
    };
  } catch {
    return {
      success: false,
      error: 'Network error occurred while updating lead archive status',
      errorCode: 'NETWORK_ERROR',
    };
  }
}

/**
 * Admin: Update lead priority
 */
export async function updateAdminLeadPriority(
  id: string,
  priority: string
): Promise<ApiResponse<LeadItem>> {
  return updateAdminLead(id, { priority });
}

/**
 * Admin: Append internal note to lead
 */
export async function addAdminLeadNote(
  id: string,
  content: string
): Promise<ApiResponse<LeadItem>> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(resolveApiUrl(base, `/admin/leads/${id}/notes`), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });

    const body = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        success: false,
        error: body?.error?.message || `HTTP Error ${res.status}`,
        errorCode: body?.error?.code,
      };
    }

    return {
      success: true,
      data: body.data,
      message: body.message,
    };
  } catch {
    return {
      success: false,
      error: 'Network error occurred while appending note',
      errorCode: 'NETWORK_ERROR',
    };
  }
}

/**
 * Admin: Delete lead
 */
export async function deleteAdminLead(id: string): Promise<ApiResponse<{ id: string }>> {
  try {
    const base = getApiBaseUrl();
    const res = await fetch(resolveApiUrl(base, `/admin/leads/${id}`), {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });

    const body = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        success: false,
        error: body?.error?.message || `HTTP Error ${res.status}`,
        errorCode: body?.error?.code,
      };
    }

    return {
      success: true,
      data: body.data,
      message: body.message,
    };
  } catch {
    return {
      success: false,
      error: 'Network error occurred while removing lead',
      errorCode: 'NETWORK_ERROR',
    };
  }
}
