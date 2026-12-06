import {
  CareerApplicationNotificationPayload,
  LeadNotificationPayload,
} from './email.types';

export const OFFICIAL_CONTACT_EMAIL = 'kalkacomediaconsultancy@gmail.com';
export const OFFICIAL_SWITCHBOARD_PHONE = '+91 87450 01570 / +91 76830 15257';

/**
 * Escapes HTML special characters to neutralize injection in HTML email templates.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strips CR/LF/NUL characters from single-line header and subject strings (prevents header injection).
 */
export function sanitizeSingleLine(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

/**
 * Normalizes multi-line body text (removes NUL bytes and standardizes CRLF/CR line breaks).
 */
export function sanitizeMultiLine(value: string): string {
  return value.replace(/\0+/g, '').replace(/\r\n?/g, '\n').trim();
}

/**
 * Renders a safe mailto anchor only if the email contains no query/fragment/quote characters.
 */
function renderSafeMailtoLink(email: string, linkColorHex: string): string {
  const safeText = escapeHtml(email);
  const isMailtoSafe = /^[^\s<>@"'?#\\;\r\n]+@[^\s<>@"'?#\\;\r\n]+\.[^\s<>@"'?#\\;\r\n]+$/.test(email);
  if (!isMailtoSafe) {
    return safeText;
  }
  return `<a href="mailto:${safeText}" style="color: ${linkColorHex}; text-decoration: none; font-weight: 500;">${safeText}</a>`;
}

/**
 * Allows only safe http(s) URLs in template anchors; returns null for unsafe schemes (e.g. javascript:, data:).
 */
function sanitizeSafeHttpUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function buildAdminLeadNotification(payload: LeadNotificationPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const safeName = sanitizeSingleLine(payload.fullName);
  const safeCompany = sanitizeSingleLine(payload.company);
  const safeEmail = sanitizeSingleLine(payload.email);
  const safePhone = sanitizeSingleLine(payload.phone);
  const safeWhatsapp = payload.whatsapp ? sanitizeSingleLine(payload.whatsapp) : undefined;
  const safeDesignation = payload.designation ? sanitizeSingleLine(payload.designation) : undefined;
  const safeEnquiryType = sanitizeSingleLine(payload.enquiryType);
  const safeService = payload.service ? sanitizeSingleLine(payload.service) : undefined;
  const safeIndustry = payload.industry ? sanitizeSingleLine(payload.industry) : undefined;
  const safeSource = sanitizeSingleLine(payload.source);
  const safeSourcePage = payload.sourcePage ? sanitizeSingleLine(payload.sourcePage) : '/contact';
  const safeRef = payload.referenceId ? sanitizeSingleLine(payload.referenceId) : 'Pending Reference';
  const safeMessage = sanitizeMultiLine(payload.message);
  const submittedAtUtc = new Date(payload.createdAt).toUTCString();

  const urgencyUpper = sanitizeSingleLine(payload.urgency).toUpperCase();
  const urgencyTag =
    payload.urgency === 'crisis'
      ? '[ACUTE CRISIS] '
      : payload.urgency === 'priority'
      ? '[PRIORITY] '
      : '';

  const subject = sanitizeSingleLine(
    `${urgencyTag}New Executive Inquiry: ${safeName} (${safeCompany}) [Ref: ${safeRef}]`
  );

  const text = [
    'KALKA CO. — NEW CONSULTATION INQUIRY',
    '====================================',
    `Reference ID:  ${safeRef}`,
    `Urgency Level: ${urgencyUpper}`,
    `Enquiry Type:  ${safeEnquiryType}`,
    `Submitted At:  ${submittedAtUtc}`,
    '',
    'CLIENT / CONTACT DETAILS',
    '------------------------',
    `Name:          ${safeName}`,
    `Organization:  ${safeCompany}`,
    `Role/Title:    ${safeDesignation || 'Not specified'}`,
    `Email:         ${safeEmail}`,
    `Phone:         ${safePhone}`,
    `WhatsApp:      ${safeWhatsapp || 'Same as phone'}`,
    '',
    'PRACTICE CONTEXT',
    '----------------',
    `Practice Area: ${safeService || 'General Advisory'}`,
    `Industry:      ${safeIndustry || 'Not specified'}`,
    `Source:        ${safeSource} (${safeSourcePage})`,
    '',
    'EXECUTIVE BRIEF / MESSAGE',
    '-------------------------',
    safeMessage,
    '',
    '--',
    'Kalka Co. Media Consultancy Administrative Desk',
    'Confidential & Proprietary',
  ].join('\n');

  const badgeClass =
    payload.urgency === 'crisis'
      ? 'badge-crisis'
      : payload.urgency === 'priority'
      ? 'badge-priority'
      : 'badge-standard';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b1120; color: #f1f5f9; padding: 24px 16px; margin: 0; }
    .card { max-width: 600px; margin: 0 auto; background: #0f172a; border: 1px solid #1e293b; border-radius: 12px; overflow: hidden; }
    .header { background: #020617; padding: 24px; border-bottom: 1px solid #1e293b; }
    .header h1 { margin: 0; font-size: 18px; color: #f8fafc; font-weight: 700; letter-spacing: 0.05em; }
    .ref-line { margin-top: 6px; font-size: 12px; color: #94a3b8; font-family: monospace; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 11px; font-weight: 600; text-transform: uppercase; margin-top: 10px; }
    .badge-crisis { background: rgba(225, 29, 72, 0.2); color: #fb7185; border: 1px solid rgba(225, 29, 72, 0.4); }
    .badge-priority { background: rgba(245, 158, 11, 0.2); color: #fcd34d; border: 1px solid rgba(245, 158, 11, 0.4); }
    .badge-standard { background: rgba(51, 65, 85, 0.5); color: #cbd5e1; border: 1px solid #334155; }
    .content { padding: 24px; }
    .section-title { font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; color: #94a3b8; margin-top: 16px; margin-bottom: 10px; border-bottom: 1px solid #1e293b; padding-bottom: 4px; }
    table.details { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    table.details td { width: 50%; vertical-align: top; padding: 6px 8px 10px 0; }
    .label { font-size: 11px; color: #64748b; text-transform: uppercase; }
    .value { font-size: 13px; color: #f1f5f9; font-weight: 500; margin-top: 2px; word-break: break-word; }
    .message-box { background: #020617; border: 1px solid #1e293b; border-radius: 8px; padding: 16px; font-size: 13px; line-height: 1.6; color: #e2e8f0; white-space: pre-wrap; margin-top: 8px; word-break: break-word; }
    .footer { background: #020617; padding: 16px 24px; border-top: 1px solid #1e293b; font-size: 11px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>KALKA CO. — EXECUTIVE INQUIRY RECEIVED</h1>
      <div class="ref-line">Reference ID: ${escapeHtml(safeRef)} &bull; ${escapeHtml(submittedAtUtc)}</div>
      <span class="badge ${badgeClass}">${escapeHtml(urgencyUpper)} PROTOCOL</span>
    </div>
    <div class="content">
      <div class="section-title">Institutional Contact Details</div>
      <table class="details" role="presentation">
        <tr>
          <td>
            <div class="label">Full Name</div>
            <div class="value">${escapeHtml(safeName)}</div>
          </td>
          <td>
            <div class="label">Enterprise / Organization</div>
            <div class="value">${escapeHtml(safeCompany)}</div>
          </td>
        </tr>
        <tr>
          <td>
            <div class="label">Email Address</div>
            <div class="value">${renderSafeMailtoLink(safeEmail, '#f59e0b')}</div>
          </td>
          <td>
            <div class="label">Phone Number</div>
            <div class="value">${escapeHtml(safePhone)}</div>
          </td>
        </tr>
        <tr>
          <td>
            <div class="label">Designation / Role</div>
            <div class="value">${escapeHtml(safeDesignation || 'Not specified')}</div>
          </td>
          <td>
            <div class="label">Enquiry Classification</div>
            <div class="value">${escapeHtml(safeEnquiryType)}</div>
          </td>
        </tr>
      </table>

      <div class="section-title">Practice &amp; Advisory Scope</div>
      <table class="details" role="presentation">
        <tr>
          <td>
            <div class="label">Service Practice</div>
            <div class="value">${escapeHtml(safeService || 'General Strategic Counsel')}</div>
          </td>
          <td>
            <div class="label">Industry Sector</div>
            <div class="value">${escapeHtml(safeIndustry || 'Not specified')}</div>
          </td>
        </tr>
        <tr>
          <td colspan="2">
            <div class="label">Source &amp; Origin</div>
            <div class="value">${escapeHtml(safeSource)} (${escapeHtml(safeSourcePage)})</div>
          </td>
        </tr>
      </table>

      <div class="section-title">Executive Brief</div>
      <div class="message-box">${escapeHtml(safeMessage)}</div>
    </div>
    <div class="footer">
      Kalka Co. Media Consultancy &bull; Privileged &amp; Confidential Counsel
    </div>
  </div>
</body>
</html>`;

  return { subject, html, text };
}

export function buildVisitorAcknowledgement(
  payload: LeadNotificationPayload,
  contactEmail = OFFICIAL_CONTACT_EMAIL
): {
  subject: string;
  html: string;
  text: string;
} {
  const safeName = sanitizeSingleLine(payload.fullName);
  const safeCompany = sanitizeSingleLine(payload.company);
  const safeRef = payload.referenceId ? sanitizeSingleLine(payload.referenceId) : 'Pending Reference';
  const safeContactEmail = sanitizeSingleLine(contactEmail || OFFICIAL_CONTACT_EMAIL);

  const subject = sanitizeSingleLine(
    `Consultation Inquiry Received (Ref: ${safeRef}) | Kalka Co. Media Consultancy`
  );

  const text = [
    `Dear ${safeName},`,
    '',
    `Thank you for contacting Kalka Co. Media Consultancy regarding ${safeCompany}.`,
    '',
    `We confirm that your consultation inquiry has been received and recorded under reference ID: ${safeRef}.`,
    'All submissions are treated with strict professional discretion.',
    '',
    'NEXT STEPS',
    '----------',
    '- Our advisory leadership will review your submitted brief.',
    '- We will follow up using the contact details you provided once your inquiry has been reviewed.',
    '',
    'OFFICIAL CONTACT INFORMATION',
    '----------------------------',
    `Email:  ${safeContactEmail}`,
    `Phone:  ${OFFICIAL_SWITCHBOARD_PHONE}`,
    '',
    'Sincerely,',
    '',
    'Executive Advisory Desk',
    'Kalka Co. Media Consultancy',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #0f172a; padding: 24px 16px; margin: 0; }
    .card { max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
    .header { background: #0f172a; padding: 28px 24px; text-align: center; color: #ffffff; }
    .brand { font-size: 18px; font-weight: 700; letter-spacing: 0.1em; color: #f8fafc; margin-bottom: 4px; }
    .subbrand { font-size: 11px; text-transform: uppercase; letter-spacing: 0.15em; color: #f59e0b; }
    .content { padding: 32px 24px; font-size: 14px; line-height: 1.6; color: #334155; }
    .content h2 { font-size: 18px; color: #0f172a; margin-top: 0; margin-bottom: 16px; }
    .callout { background: #f8fafc; border-left: 3px solid #f59e0b; padding: 12px 16px; border-radius: 0 8px 8px 0; margin: 20px 0; font-size: 13px; color: #475569; }
    .ref-pill { font-family: monospace; font-weight: 600; color: #0f172a; }
    .footer { background: #f1f5f9; padding: 18px 24px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="brand">KALKA CO. MEDIA CONSULTANCY</div>
      <div class="subbrand">Strategic Communication. Lasting Impact.</div>
    </div>
    <div class="content">
      <h2>Consultation Inquiry Received</h2>
      <p>Dear ${escapeHtml(safeName)},</p>
      <p>Thank you for reaching out to Kalka Co. Media Consultancy on behalf of <strong>${escapeHtml(safeCompany)}</strong>.</p>
      <p>Your inquiry has been securely recorded under reference ID <span class="ref-pill">${escapeHtml(safeRef)}</span>. All consultation submissions are handled in confidence by our advisory desk.</p>

      <div class="callout">
        <strong>Next Steps:</strong> Our advisory leadership will review your submitted brief and follow up through the contact details provided.
      </div>

      <p>If you need to share supplementary information, please reply to this message or contact us at ${renderSafeMailtoLink(safeContactEmail, '#d97706')} or ${escapeHtml(OFFICIAL_SWITCHBOARD_PHONE)}.</p>

      <p style="margin-top: 24px;">Sincerely,<br><strong>Executive Advisory Desk</strong><br>Kalka Co. Media Consultancy</p>
    </div>
    <div class="footer">
      Kalka Co. Media Consultancy &bull; Strict Advisory Confidentiality
    </div>
  </div>
</body>
</html>`;

  return { subject, html, text };
}

/**
 * Builds the prepared HR notification template for Phase 2D career applications.
 * Deliberately excludes applicant resume links/URLs: resume access control and
 * authenticated admin downloads remain deferred to Phase 2D private storage design.
 */
export function buildCareerApplicationNotification(
  payload: CareerApplicationNotificationPayload
): {
  subject: string;
  html: string;
  text: string;
} {
  const safeRole = sanitizeSingleLine(payload.roleTitle);
  const safeName = sanitizeSingleLine(payload.fullName);
  const safeEmail = payload.email ? sanitizeSingleLine(payload.email) : undefined;
  const safePhone = payload.phone ? sanitizeSingleLine(payload.phone) : undefined;
  const safeDept = payload.department ? sanitizeSingleLine(payload.department) : 'Advisory Practice';
  const safeRef = payload.applicationReferenceId
    ? sanitizeSingleLine(payload.applicationReferenceId)
    : 'Pending Reference';
  const safeLinkedin = sanitizeSafeHttpUrl(payload.linkedinUrl);
  const safePortfolio = sanitizeSafeHttpUrl(payload.portfolioUrl);
  const safeAdminUrl = sanitizeSafeHttpUrl(payload.adminPortalUrl);
  const safeCoverNote = payload.coverNote ? sanitizeMultiLine(payload.coverNote) : undefined;
  const submittedAtUtc = new Date(payload.submittedAt).toUTCString();

  const subject = sanitizeSingleLine(
    `New Career Application: ${safeRole} — ${safeName} [Ref: ${safeRef}]`
  );

  const text = [
    'KALKA CO. — NEW CANDIDATE APPLICATION',
    '=====================================',
    `Reference ID: ${safeRef}`,
    `Position:     ${safeRole}`,
    `Department:   ${safeDept}`,
    `Submitted At: ${submittedAtUtc}`,
    '',
    'CANDIDATE SUMMARY',
    '-----------------',
    `Full Name:    ${safeName}`,
    ...(safeEmail ? [`Email:        ${safeEmail}`] : []),
    ...(safePhone ? [`Phone:        ${safePhone}`] : []),
    ...(safeLinkedin ? [`LinkedIn:     ${safeLinkedin}`] : []),
    ...(safePortfolio ? [`Portfolio:    ${safePortfolio}`] : []),
    ...(safeCoverNote ? ['', 'COVER NOTE', '----------', safeCoverNote] : []),
    '',
    'ADMINISTRATION',
    '--------------',
    safeAdminUrl
      ? `Review dossier and download resume in the authenticated portal: ${safeAdminUrl}`
      : 'Review full dossier and download resume inside the authenticated Admin Recruitment Dashboard.',
    '',
    '--',
    'Kalka Co. Media Consultancy Talent Desk',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b1120; color: #f1f5f9; padding: 24px 16px; margin: 0; }
    .card { max-width: 600px; margin: 0 auto; background: #0f172a; border: 1px solid #1e293b; border-radius: 12px; overflow: hidden; }
    .header { background: #020617; padding: 24px; border-bottom: 1px solid #1e293b; }
    .header h1 { margin: 0; font-size: 18px; color: #f8fafc; font-weight: 700; }
    .meta { margin-top: 6px; font-size: 12px; color: #94a3b8; font-family: monospace; }
    .content { padding: 24px; }
    .label { font-size: 11px; color: #64748b; text-transform: uppercase; margin-top: 10px; }
    .value { font-size: 13px; color: #f1f5f9; font-weight: 500; margin-top: 2px; word-break: break-word; }
    .note-box { background: #020617; border: 1px solid #1e293b; border-radius: 8px; padding: 14px; font-size: 13px; line-height: 1.6; color: #e2e8f0; white-space: pre-wrap; margin-top: 8px; word-break: break-word; }
    .portal-box { margin-top: 18px; padding: 14px; background: #020617; border: 1px solid #1e293b; border-radius: 8px; font-size: 12px; color: #cbd5e1; }
    .footer { background: #020617; padding: 16px 24px; border-top: 1px solid #1e293b; font-size: 11px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>KALKA CO. — CAREER APPLICATION</h1>
      <div class="meta">Reference ID: ${escapeHtml(safeRef)} &bull; ${escapeHtml(submittedAtUtc)}</div>
    </div>
    <div class="content">
      <div class="label">Position Applied For</div>
      <div class="value">${escapeHtml(safeRole)} (${escapeHtml(safeDept)})</div>

      <div class="label">Candidate Name</div>
      <div class="value">${escapeHtml(safeName)}</div>

      ${safeEmail ? `<div class="label">Email</div><div class="value">${renderSafeMailtoLink(safeEmail, '#f59e0b')}</div>` : ''}
      ${safePhone ? `<div class="label">Phone</div><div class="value">${escapeHtml(safePhone)}</div>` : ''}
      ${safeLinkedin ? `<div class="label">LinkedIn</div><div class="value"><a href="${escapeHtml(safeLinkedin)}" style="color: #f59e0b; text-decoration: none;">${escapeHtml(safeLinkedin)}</a></div>` : ''}
      ${safePortfolio ? `<div class="label">Portfolio</div><div class="value"><a href="${escapeHtml(safePortfolio)}" style="color: #f59e0b; text-decoration: none;">${escapeHtml(safePortfolio)}</a></div>` : ''}
      ${safeCoverNote ? `<div class="label">Cover Note</div><div class="note-box">${escapeHtml(safeCoverNote)}</div>` : ''}

      <div class="portal-box">
        ${
          safeAdminUrl
            ? `Review the full application dossier and retrieve the candidate resume from the authenticated portal: <a href="${escapeHtml(safeAdminUrl)}" style="color: #f59e0b; text-decoration: none;">Open Admin Portal</a>`
            : 'Review the full application dossier and retrieve the candidate resume inside the authenticated Admin Recruitment Dashboard.'
        }
      </div>
    </div>
    <div class="footer">
      Kalka Co. Media Consultancy &bull; Confidential Talent Desk
    </div>
  </div>
</body>
</html>`;

  return { subject, html, text };
}

/**
 * Builds candidate confirmation acknowledgement email after persisted career application.
 * Does NOT promise interview selection or specific response deadlines.
 */
export function buildCandidateApplicationAcknowledgement(
  payload: CareerApplicationNotificationPayload,
  contactEmail = OFFICIAL_CONTACT_EMAIL
): {
  subject: string;
  html: string;
  text: string;
} {
  const safeName = sanitizeSingleLine(payload.fullName);
  const safeRole = sanitizeSingleLine(payload.roleTitle);
  const safeRef = payload.applicationReferenceId
    ? sanitizeSingleLine(payload.applicationReferenceId)
    : 'Pending Reference';
  const safeContactEmail = sanitizeSingleLine(contactEmail || OFFICIAL_CONTACT_EMAIL);

  const subject = sanitizeSingleLine(
    `Application Received: ${safeRole} (Ref: ${safeRef}) | Kalka Co. Media Consultancy`
  );

  const text = [
    `Dear ${safeName},`,
    '',
    `Thank you for submitting your application for the role of ${safeRole} at Kalka Co. Media Consultancy.`,
    '',
    `We confirm that your application and credentials have been securely received and recorded under reference ID: ${safeRef}.`,
    'Our talent and advisory leadership team reviews submitted profiles carefully.',
    '',
    'OFFICIAL CONTACT INFORMATION',
    '----------------------------',
    `Email:  ${safeContactEmail}`,
    `Phone:  ${OFFICIAL_SWITCHBOARD_PHONE}`,
    '',
    'Sincerely,',
    '',
    'Talent & Advisory Desk',
    'Kalka Co. Media Consultancy',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #0f172a; padding: 24px 16px; margin: 0; }
    .card { max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
    .header { background: #0f172a; padding: 28px 24px; text-align: center; color: #ffffff; }
    .brand { font-size: 18px; font-weight: 700; letter-spacing: 0.1em; color: #f8fafc; margin-bottom: 4px; }
    .subbrand { font-size: 11px; text-transform: uppercase; letter-spacing: 0.15em; color: #f59e0b; }
    .content { padding: 32px 24px; font-size: 14px; line-height: 1.6; color: #334155; }
    .content h2 { font-size: 18px; color: #0f172a; margin-top: 0; margin-bottom: 16px; }
    .ref-pill { font-family: monospace; font-weight: 600; color: #0f172a; }
    .footer { background: #f1f5f9; padding: 18px 24px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="brand">KALKA CO. MEDIA CONSULTANCY</div>
      <div class="subbrand">Careers &amp; Talent Desk</div>
    </div>
    <div class="content">
      <h2>Application Received</h2>
      <p>Dear ${escapeHtml(safeName)},</p>
      <p>Thank you for applying for the position of <strong>${escapeHtml(safeRole)}</strong> at Kalka Co. Media Consultancy.</p>
      <p>We confirm that your application and resume have been securely recorded under reference ID <span class="ref-pill">${escapeHtml(safeRef)}</span>.</p>
      <p>Our talent desk reviews submissions in confidence and will reach out if your credentials align with current role requirements.</p>
      <p>For recruitment inquiries, contact us at ${renderSafeMailtoLink(safeContactEmail, '#d97706')} or ${escapeHtml(OFFICIAL_SWITCHBOARD_PHONE)}.</p>
      <p style="margin-top: 24px;">Sincerely,<br><strong>Talent &amp; Advisory Desk</strong><br>Kalka Co. Media Consultancy</p>
    </div>
    <div class="footer">
      Kalka Co. Media Consultancy &bull; Strict Applicant Confidentiality
    </div>
  </div>
</body>
</html>`;

  return { subject, html, text };
}
