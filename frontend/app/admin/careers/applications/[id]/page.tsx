'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Download,
  FileText,
  Mail,
  Phone,
  Briefcase,
  ExternalLink,
  Archive,
  RotateCcw,
  Trash2,
  AlertCircle,
  Send,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import {
  addAdminCareerApplicationNote,
  archiveAdminCareerApplication,
  CareerApplicationDetail,
  CareerApplicationStatus,
  deleteAdminCareerApplication,
  fetchAdminCareerApplicationById,
  getAdminResumeDownloadUrl,
  updateAdminCareerApplicationStatus,
} from '@/lib/api/careerApplications';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

const ALLOWED_TRANSITIONS: Record<CareerApplicationStatus, CareerApplicationStatus[]> = {
  RECEIVED: ['UNDER_REVIEW', 'SHORTLISTED', 'REJECTED'],
  UNDER_REVIEW: ['SHORTLISTED', 'INTERVIEW_SCHEDULED', 'REJECTED'],
  SHORTLISTED: ['INTERVIEW_SCHEDULED', 'SELECTED', 'REJECTED'],
  INTERVIEW_SCHEDULED: ['SELECTED', 'REJECTED'],
  SELECTED: [],
  REJECTED: [],
};

const STATUS_BADGE_CLASS: Record<CareerApplicationStatus, string> = {
  RECEIVED: 'bg-blue-500/10 text-blue-300 border-blue-500/30',
  UNDER_REVIEW: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  SHORTLISTED: 'bg-purple-500/10 text-purple-300 border-purple-500/30',
  INTERVIEW_SCHEDULED: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30',
  SELECTED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  REJECTED: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
};

export default function AdminCareerApplicationDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const { user, hasPermission } = useAdminAuth();
  const canView = hasPermission('applications:view');
  const canManage = hasPermission('applications:manage');
  const canDownload = hasPermission('applications:download');
  const canArchive = hasPermission('applications:archive');
  const canDelete = hasPermission('applications:delete') || user?.role === 'SUPER_ADMIN';

  const [application, setApplication] = useState<CareerApplicationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusReason, setStatusReason] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [noteContent, setNoteContent] = useState('');
  const [submittingNote, setSubmittingNote] = useState(false);

  const [archiving, setArchiving] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadApplication = useCallback(async () => {
    if (!id || !canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminCareerApplicationById(id);
      if (res.success && res.data) {
        setApplication(res.data);
      } else {
        setError(res.error || 'Failed to load application dossier.');
      }
    } catch {
      setError('Network error occurred while loading application dossier.');
    } finally {
      setLoading(false);
    }
  }, [id, canView]);

  useEffect(() => {
    loadApplication();
  }, [loadApplication]);

  const handleStatusTransition = async (
    nextStatus: CareerApplicationStatus,
    confirmReopen = false
  ) => {
    if (!application || !canManage) return;
    setUpdatingStatus(true);
    setActionError(null);
    try {
      const res = await updateAdminCareerApplicationStatus(application._id, {
        status: nextStatus,
        expectedCurrentStatus: application.status,
        reason: statusReason.trim() || undefined,
        confirmReopen,
      });
      if (res.success && res.data) {
        setApplication(res.data);
        setStatusReason('');
      } else {
        setActionError(res.error || 'Failed to update application status.');
      }
    } catch {
      setActionError('Network error while updating application status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!application || !canManage || noteContent.trim().length < 2) return;
    setSubmittingNote(true);
    setActionError(null);
    try {
      const res = await addAdminCareerApplicationNote(application._id, noteContent.trim());
      if (res.success && res.data) {
        setApplication(res.data);
        setNoteContent('');
      } else {
        setActionError(res.error || 'Failed to save internal HR note.');
      }
    } catch {
      setActionError('Network error while saving internal HR note.');
    } finally {
      setSubmittingNote(false);
    }
  };

  const handleArchiveToggle = async () => {
    if (!application || !canArchive) return;
    setArchiving(true);
    setActionError(null);
    try {
      const res = await archiveAdminCareerApplication(application._id, !application.archived);
      if (res.success && res.data) {
        setApplication(res.data);
      } else {
        setActionError(res.error || 'Failed to update archive state.');
      }
    } catch {
      setActionError('Network error while updating archive state.');
    } finally {
      setArchiving(false);
    }
  };

  const handlePermanentDelete = async () => {
    if (!application || !canDelete) return;
    setIsDeleting(true);
    setActionError(null);
    try {
      const res = await deleteAdminCareerApplication(application._id);
      if (res.success) {
        if (res.data?.storageDeleted === false) {
          router.replace('/admin/careers?tab=applications&cleanupWarning=1');
        } else {
          router.replace('/admin/careers?tab=applications');
        }
      } else {
        setActionError(res.error || 'Failed to delete application permanently.');
        setShowDeleteModal(false);
      }
    } catch {
      setActionError('Network error while deleting application.');
      setShowDeleteModal(false);
    } finally {
      setIsDeleting(false);
    }
  };

  if (!canView) {
    return (
      <div className="p-8 rounded-xl bg-slate-900 border border-rose-800/60 text-center space-y-3">
        <h2 className="text-lg font-serif font-bold text-white">Access Restricted</h2>
        <p className="text-sm text-slate-400">
          Viewing candidate applications and resumes requires explicit recruitment permissions (`applications:view`).
        </p>
        <Link href="/admin/careers" className="text-xs text-amber-400 hover:underline inline-block">
          Return to Careers
        </Link>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-10 text-center text-slate-400 text-sm">
        Loading confidential application dossier...
      </div>
    );
  }

  if (error || !application) {
    return (
      <div className="p-8 rounded-xl bg-slate-900 border border-slate-800 text-center space-y-4">
        <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
        <p className="text-sm text-rose-300">{error || 'Application dossier not found.'}</p>
        <Link
          href="/admin/careers?tab=applications"
          className="inline-flex items-center gap-2 text-xs text-amber-400 hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Applications
        </Link>
      </div>
    );
  }

  const nextStatuses = ALLOWED_TRANSITIONS[application.status] || [];
  const isTerminal = application.status === 'SELECTED' || application.status === 'REJECTED';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <Link
            href="/admin/careers?tab=applications"
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-amber-400 mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Applications
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-serif font-bold text-white">
              {application.fullName}
            </h1>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-mono uppercase border ${STATUS_BADGE_CLASS[application.status]}`}
            >
              {application.status.replace(/_/g, ' ')}
            </span>
            {application.archived && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono bg-slate-800 text-slate-400 border border-slate-700">
                ARCHIVED
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 font-mono mt-1">
            Ref: {application.applicationRef} &bull; Applied Role: {application.jobTitleSnapshot}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canArchive && (
            <button
              onClick={handleArchiveToggle}
              disabled={archiving}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-900 border border-slate-700 text-slate-200 hover:border-amber-500 disabled:opacity-50"
            >
              {application.archived ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore
                </>
              ) : (
                <>
                  <Archive className="w-3.5 h-3.5" />
                  Archive
                </>
              )}
            </button>
          )}
          {canDelete && (
            <button
              onClick={() => setShowDeleteModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-rose-950/50 border border-rose-800/60 text-rose-300 hover:bg-rose-900/50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Permanently
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="p-4 rounded-lg bg-rose-950/40 border border-rose-800 text-rose-300 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Applicant Dossier & Resume */}
        <div className="lg:col-span-2 space-y-6">
          <div className="p-6 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
            <h2 className="text-sm font-mono uppercase tracking-wider text-amber-400 font-semibold">
              Candidate Credentials
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800/80">
                <div className="text-[11px] uppercase text-slate-500 font-mono">Email</div>
                <div className="flex items-center gap-2 text-slate-200 mt-1 break-all">
                  <Mail className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                  <span>{application.email}</span>
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800/80">
                <div className="text-[11px] uppercase text-slate-500 font-mono">Phone</div>
                <div className="flex items-center gap-2 text-slate-200 mt-1">
                  <Phone className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                  <span>{application.phone}</span>
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800/80">
                <div className="text-[11px] uppercase text-slate-500 font-mono">Applied Position</div>
                <div className="flex items-center gap-2 text-slate-200 mt-1">
                  <Briefcase className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                  <span>{application.jobTitleSnapshot}</span>
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800/80">
                <div className="text-[11px] uppercase text-slate-500 font-mono">Experience Summary</div>
                <div className="text-slate-200 mt-1">
                  {application.relevantExperience || 'Not specified'}
                </div>
              </div>
            </div>

            {(application.linkedinUrl || application.portfolioUrl) && (
              <div className="flex flex-wrap gap-3 pt-1">
                {application.linkedinUrl && (
                  <a
                    href={application.linkedinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-amber-400 hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    LinkedIn Profile
                  </a>
                )}
                {application.portfolioUrl && (
                  <a
                    href={application.portfolioUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-amber-400 hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Portfolio Link
                  </a>
                )}
              </div>
            )}

            {application.coverNote && (
              <div className="pt-2">
                <div className="text-[11px] uppercase text-slate-500 font-mono mb-2">
                  Cover Note
                </div>
                <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {application.coverNote}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 text-xs text-slate-400 pt-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>
                Applicant privacy notice acknowledged on{' '}
                {new Date(application.privacyAcknowledgedAt).toLocaleString()}
              </span>
            </div>
          </div>

          {/* Secure Resume Card */}
          <div className="p-6 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-400">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">
                  {application.resume?.originalFilename || 'resume.pdf'}
                </div>
                <div className="text-xs text-slate-400 font-mono">
                  PDF &bull;{' '}
                  {application.resume
                    ? `${Math.max(1, Math.round(application.resume.sizeBytes / 1024))} KB`
                    : '—'}{' '}
                  &bull; Private Storage ({application.resume?.provider || 'unavailable'})
                </div>
              </div>
            </div>

            {canDownload ? (
              <a
                href={getAdminResumeDownloadUrl(application._id)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors"
              >
                <Download className="w-4 h-4" />
                Download Resume (PDF)
              </a>
            ) : (
              <span className="text-xs text-slate-500 font-mono">
                Download requires applications:download
              </span>
            )}
          </div>

          {/* Internal HR Notes */}
          <div className="p-6 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
            <h2 className="text-sm font-mono uppercase tracking-wider text-amber-400 font-semibold">
              Internal HR Notes (Private)
            </h2>

            {canManage && (
              <form onSubmit={handleAddNote} className="space-y-3">
                <textarea
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  rows={3}
                  placeholder="Record confidential interview feedback or assessment notes..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submittingNote || noteContent.trim().length < 2}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-100 hover:border-amber-500 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submittingNote ? 'Saving Note...' : 'Add Internal Note'}
                </button>
              </form>
            )}

            <div className="space-y-3 pt-2">
              {application.notes.length === 0 ? (
                <p className="text-xs text-slate-500">No internal HR notes recorded yet.</p>
              ) : (
                application.notes.map((note) => (
                  <div
                    key={note._id}
                    className="p-3.5 rounded-lg bg-slate-950 border border-slate-800/80 space-y-1"
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                      <span className="text-amber-400">{note.author}</span>
                      <span>{new Date(note.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="text-sm text-slate-200 whitespace-pre-wrap">{note.content}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right: Status Workflow & Audit Trail */}
        <div className="space-y-6">
          <div className="p-6 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
            <h2 className="text-sm font-mono uppercase tracking-wider text-amber-400 font-semibold">
              Application Stage
            </h2>

            {canManage ? (
              <div className="space-y-3">
                <input
                  type="text"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Optional transition rationale..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />

                {nextStatuses.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {nextStatuses.map((target) => (
                      <button
                        key={target}
                        disabled={updatingStatus}
                        onClick={() => handleStatusTransition(target, false)}
                        className="w-full px-3 py-2 rounded-lg text-xs font-mono font-semibold text-left border border-slate-700 bg-slate-950 hover:border-amber-500 text-slate-200 disabled:opacity-50"
                      >
                        Move to {target.replace(/_/g, ' ')}
                      </button>
                    ))}
                  </div>
                ) : isTerminal ? (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-400">
                      This application is in a terminal decision state ({application.status}).
                    </p>
                    <button
                      disabled={updatingStatus}
                      onClick={() => {
                        if (
                          window.confirm(
                            'Reopen this closed decision back to UNDER REVIEW? This transition will be logged in audit history.'
                          )
                        ) {
                          handleStatusTransition('UNDER_REVIEW', true);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-lg text-xs font-mono font-semibold border border-amber-700/60 bg-amber-950/30 text-amber-300 hover:bg-amber-950/60 disabled:opacity-50"
                    >
                      Exceptional Reopen &rarr; UNDER REVIEW
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Status changes require `applications:manage`.
              </p>
            )}
          </div>

          <div className="p-6 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
            <h2 className="text-sm font-mono uppercase tracking-wider text-amber-400 font-semibold">
              Status Audit History
            </h2>

            <div className="space-y-3">
              {application.statusHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No transitions recorded.</p>
              ) : (
                application.statusHistory.map((evt) => (
                  <div
                    key={evt._id}
                    className="p-3 rounded-lg bg-slate-950/60 border border-slate-800/70 space-y-1 text-xs"
                  >
                    <div className="font-mono text-slate-200">
                      {evt.fromStatus} &rarr;{' '}
                      <span className="text-amber-400 font-semibold">{evt.toStatus}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>
                        {evt.changedBy} &bull; {new Date(evt.changedAt).toLocaleString()}
                      </span>
                    </div>
                    {evt.reason && (
                      <div className="text-slate-300 text-xs pt-1">{evt.reason}</div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-xl bg-slate-900 border border-rose-800/80 p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-serif font-bold text-white">
              Permanently Delete Application?
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              This will permanently remove candidate <strong>{application.fullName}</strong> ({application.applicationRef}), all internal HR notes, and the private resume file. This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowDeleteModal(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handlePermanentDelete}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Confirm Permanent Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
