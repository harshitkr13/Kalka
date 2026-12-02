/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';
import { News } from '../src/models/News';
import { Settings } from '../src/models/Settings';
import { Office } from '../src/models/Office';
import { User } from '../src/models/User';
import { Lead } from '../src/models/Lead';
import { Service } from '../src/models/Service';
import { Industry } from '../src/models/Industry';
import { CaseStudy } from '../src/models/CaseStudy';
import { Blog } from '../src/models/Blog';
import { Client } from '../src/models/Client';
import { TeamMember } from '../src/models/TeamMember';
import { Award } from '../src/models/Award';
import { Career } from '../src/models/Career';
import { CareerApplication } from '../src/models/CareerApplication';
import { MediaAsset } from '../src/models/MediaAsset';
import { createAuthenticatedSession } from './helpers/sessionTestHelper';

describe('Phase 2G — Admin Dashboard Refinement, News, Settings, Offices, Users & Lead Operations', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('News Administration & Publication Workflow', () => {
    it('blocks unauthenticated and unauthorized roles cleanly while letting EDITOR draft and CONTENT_MANAGER publish/delete', async () => {
      const unauth = await request(app).get('/api/admin/news');
      expect(unauth.status).toBe(401);

      const hrSession = await createAuthenticatedSession({ role: 'HR_MANAGER' });
      const hrRes = await hrSession.agent.get('/api/admin/news');
      expect(hrRes.status).toBe(403);

      // EDITOR can create draft news, but cannot publish or delete
      const editorSession = await createAuthenticatedSession({ role: 'EDITOR' });
      vi.spyOn(News, 'findOne').mockResolvedValue(null as any);
      vi.spyOn(News, 'create').mockResolvedValue({
        _id: '65f1a2b3c4d5e6f7a8b9e101',
        title: 'Kalka Co. New Advisory Desk',
        slug: 'kalka-new-advisory-desk',
        status: 'draft',
      } as any);

      const draftRes = await editorSession.agent
        .post('/api/admin/news')
        .set('Origin', 'http://localhost:3000')
        .send({
          title: 'Kalka Co. New Advisory Desk',
          slug: 'kalka-new-advisory-desk',
          summary: 'Summary explaining the institutional expansion of advisory services.',
          content: 'Detailed markdown release covering the expanded public affairs practice.',
          category: 'Company Announcement',
          coverImage: '/assets/work/newsroom.webp',
          status: 'draft',
        });
      expect(draftRes.status).toBe(201);

      const editorPublishAttempt = await editorSession.agent
        .post('/api/admin/news')
        .set('Origin', 'http://localhost:3000')
        .send({
          title: 'Unauthorized Publish',
          slug: 'unauthorized-publish',
          summary: 'Attempted publication by EDITOR must fail authorization.',
          content: 'Editors cannot publish directly without news:publish permission.',
          category: 'Company Announcement',
          status: 'published',
        });
      expect(editorPublishAttempt.status).toBe(403);

      const editorDeleteAttempt = await editorSession.agent
        .delete('/api/admin/news/65f1a2b3c4d5e6f7a8b9e101')
        .set('Origin', 'http://localhost:3000');
      expect(editorDeleteAttempt.status).toBe(403);

      // CONTENT_MANAGER validates unsafe URLs, enforces MediaAsset eligibility, and publishes cleanly
      const managerSession = await createAuthenticatedSession({ role: 'CONTENT_MANAGER' });

      const xssExternalRes = await managerSession.agent
        .post('/api/admin/news')
        .set('Origin', 'http://localhost:3000')
        .send({
          title: 'Bad External Link',
          slug: 'bad-external-link',
          summary: 'Testing unsafe protocol rejection on external news links.',
          content: 'Valid news body verifying externalUrl rejects javascript payloads.',
          category: 'Company Announcement',
          externalUrl: 'javascript:alert(1)',
          status: 'published',
        });
      expect(xssExternalRes.status).toBe(422);

      // Pending deletion Cloudinary coverImage rejected via assertSelectableMediaUrls
      vi.spyOn(MediaAsset, 'find').mockReturnValue({
        select: () => ({
          lean: vi.fn().mockResolvedValue([
            {
              publicId: 'kalka/media/general/deleting-news-cover',
              lifecycleStatus: 'pending_deletion',
              secureUrl:
                'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/general/deleting-news-cover.webp',
            },
          ]),
        }),
      } as any);

      const pendingMediaRes = await managerSession.agent
        .post('/api/admin/news')
        .set('Origin', 'http://localhost:3000')
        .send({
          title: 'Pending Cover Blocked',
          slug: 'pending-cover-blocked',
          summary: 'Testing MediaAsset selectability enforcement during News creation.',
          content: 'Body confirming pending_deletion Cloudinary assets cannot attach to News.',
          category: 'Company Announcement',
          coverImage:
            'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/general/deleting-news-cover.webp',
          status: 'published',
        });
      expect(pendingMediaRes.status).toBe(409);
      expect(pendingMediaRes.body.error.code).toBe('MEDIA_ASSET_NOT_SELECTABLE');

      // Active Cloudinary cover participates in reference-write lease cleanly
      vi.spyOn(MediaAsset, 'find').mockReturnValue({
        select: () => ({ lean: vi.fn().mockResolvedValue([]) }),
      } as any);
      const leaseSpy = vi
        .spyOn(MediaAsset, 'updateMany')
        .mockResolvedValue({ acknowledged: true } as any);
      vi.spyOn(News, 'findOne').mockResolvedValue(null as any);
      vi.spyOn(News, 'create').mockResolvedValue({
        _id: '65f1a2b3c4d5e6f7a8b9e102',
        title: 'Published Advisory Milestone',
        slug: 'published-advisory-milestone',
        status: 'published',
        coverImage:
          'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/general/news-ok.webp',
      } as any);

      const okPublish = await managerSession.agent
        .post('/api/admin/news')
        .set('Origin', 'http://localhost:3000')
        .send({
          title: 'Published Advisory Milestone',
          slug: 'published-advisory-milestone',
          summary: 'Official corporate communications expansion announcement.',
          content: 'Verified Markdown announcement content.',
          category: 'Company Announcement',
          coverImage:
            'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/general/news-ok.webp',
          status: 'published',
        });
      expect(okPublish.status).toBe(201);
      expect(leaseSpy).toHaveBeenCalledTimes(2);

      // Unexpected extra payload keys rejected via .strict() and invalid publication dates rejected
      const badDateRes = await managerSession.agent
        .post('/api/admin/news')
        .set('Origin', 'http://localhost:3000')
        .send({
          title: 'Bad Date Release',
          slug: 'bad-date-release',
          summary: 'Summary validating publishedAt parsing rules.',
          content: 'Body validating publishedAt parsing rules.',
          category: 'Company Announcement',
          publishedAt: 'not-a-valid-iso-date',
          status: 'draft',
        });
      expect(badDateRes.status).toBe(422);

      // EDITOR cannot promote draft -> published, edit archived/published news, or race past concurrent publication
      const editorPatchSession = await createAuthenticatedSession({ role: 'EDITOR' });
      vi.spyOn(News, 'findById').mockResolvedValue({
        _id: '65f1a2b3c4d5e6f7a8b9e102',
        slug: 'published-advisory-milestone',
        status: 'published',
      } as any);
      const editorEditPublished = await editorPatchSession.agent
        .patch('/api/admin/news/65f1a2b3c4d5e6f7a8b9e102')
        .set('Origin', 'http://localhost:3000')
        .send({ title: 'Unauthorized Title Change' });
      expect(editorEditPublished.status).toBe(403);

      vi.spyOn(News, 'findById').mockResolvedValue({
        _id: '65f1a2b3c4d5e6f7a8b9e101',
        slug: 'kalka-new-advisory-desk',
        status: 'draft',
      } as any);
      const editorPromoteDraft = await editorPatchSession.agent
        .patch('/api/admin/news/65f1a2b3c4d5e6f7a8b9e101')
        .set('Origin', 'http://localhost:3000')
        .send({ status: 'published' });
      expect(editorPromoteDraft.status).toBe(403);

      // Concurrent publication race: initial read saw draft, atomic { _id, status: 'draft' } update finds null -> 409
      vi.spyOn(News, 'findOneAndUpdate').mockResolvedValue(null as any);
      const editorRaceUpdate = await editorPatchSession.agent
        .patch('/api/admin/news/65f1a2b3c4d5e6f7a8b9e101')
        .set('Origin', 'http://localhost:3000')
        .send({ title: 'Stale Draft Edit' });
      expect(editorRaceUpdate.status).toBe(409);
      expect(editorRaceUpdate.body.error.code).toBe('NEWS_STATE_CONFLICT');
    });
  });

  describe('Global Website Settings Governance & Public Projection', () => {
    it('restricts Settings to SUPER_ADMIN, rejects unknown/secret keys, preserves cleared social links, and masks internal fields publicly', async () => {
      const contentSession = await createAuthenticatedSession({ role: 'CONTENT_MANAGER' });
      const forbiddenGet = await contentSession.agent.get('/api/admin/settings');
      expect(forbiddenGet.status).toBe(403);
      const forbiddenPatch = await contentSession.agent
        .patch('/api/admin/settings')
        .set('Origin', 'http://localhost:3000')
        .send({ siteName: 'Hijacked' });
      expect(forbiddenPatch.status).toBe(403);

      const superSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      // Reject unallowlisted / infrastructure secret keys cleanly via .strict() Zod validation
      const injectSecretRes = await superSession.agent
        .patch('/api/admin/settings')
        .set('Origin', 'http://localhost:3000')
        .send({
          siteName: 'Kalka Co. Media Consultancy',
          RESEND_API_KEY: 're_hacked',
        });
      expect(injectSecretRes.status).toBe(422);

      // Reject unapproved social domain
      const badSocialRes = await superSession.agent
        .patch('/api/admin/settings')
        .set('Origin', 'http://localhost:3000')
        .send({
          socialLinks: {
            linkedin: 'https://evil-phishing.example.com/company/kalka',
          },
        });
      expect(badSocialRes.status).toBe(422);

      // Singleton update preserves unrelated fields while clearing twitter cleanly via atomic $set/$unset
      const baseUpdatedAt = new Date('2026-11-26T10:00:00.000Z');
      const fakeSingleton: any = {
        _id: '65f1a2b3c4d5e6f7a8b9e201',
        singletonKey: 'global',
        siteName: 'Kalka Co. Media Consultancy',
        siteTagline: 'Strategic Communication. Lasting Impact.',
        contactEmail: 'kalkacomediaconsultancy@gmail.com',
        contactPhone: '+91 87450 01570 / +91 76830 15257',
        primaryOffice: 'Faridabad, Haryana 121003',
        socialLinks: {
          linkedin: 'https://www.linkedin.com/company/kalka-co',
          twitter: 'https://x.com/kalkaco',
        },
        seoDefaults: {
          title: 'Kalka Co. Media Consultancy — Strategic Communication. Lasting Impact.',
          description: 'Original approved corporate SEO description.',
        },
        isMaintenanceMode: false,
        updatedAt: baseUpdatedAt,
      };

      const afterAtomicUpdate = {
        ...fakeSingleton,
        businessHours: '10:00 AM – 06:30 PM IST',
        whatsappNumber: undefined,
        socialLinks: {
          linkedin: 'https://www.linkedin.com/company/kalka-co',
        },
        updatedAt: new Date('2026-11-26T11:00:00.000Z'),
      };

      vi.spyOn(Settings, 'findOne').mockReturnValue({
        sort: vi.fn().mockResolvedValue(fakeSingleton),
      } as any);
      const settingsUpdateSpy = vi
        .spyOn(Settings, 'findOneAndUpdate')
        .mockResolvedValue(afterAtomicUpdate as any);

      const patchRes = await superSession.agent
        .patch('/api/admin/settings')
        .set('Origin', 'http://localhost:3000')
        .send({
          socialLinks: {
            twitter: '',
          },
          whatsappNumber: '',
          businessHours: '10:00 AM – 06:30 PM IST',
          expectedUpdatedAt: baseUpdatedAt.toISOString(),
        });
      expect(patchRes.status).toBe(200);
      expect(settingsUpdateSpy).toHaveBeenCalledWith(
        { _id: '65f1a2b3c4d5e6f7a8b9e201', updatedAt: baseUpdatedAt },
        expect.objectContaining({
          $set: expect.objectContaining({ businessHours: '10:00 AM – 06:30 PM IST' }),
          $unset: expect.objectContaining({ 'socialLinks.twitter': 1, whatsappNumber: 1 }),
        }),
        expect.objectContaining({ new: true, runValidators: true })
      );

      // Stale conflict timestamp returns 409 SETTINGS_CONFLICT without overwriting newer values
      const staleConflictRes = await superSession.agent
        .patch('/api/admin/settings')
        .set('Origin', 'http://localhost:3000')
        .send({
          businessHours: '09:00 AM – 05:00 PM IST',
          expectedUpdatedAt: '2026-11-25T00:00:00.000Z',
        });
      expect(staleConflictRes.status).toBe(409);
      expect(staleConflictRes.body.error.code).toBe('SETTINGS_CONFLICT');

      // Public GET /api/settings excludes internal singletonKey & updatedBy and keeps cleared optional fields undefined
      vi.spyOn(Settings, 'findOne').mockReturnValue({
        sort: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue({
            ...afterAtomicUpdate,
            updatedBy: '507f1f77bcf86cd799439011',
          }),
        }),
      } as any);

      const pubRes = await request(app).get('/api/settings');
      expect(pubRes.status).toBe(200);
      expect(pubRes.body.data.singletonKey).toBeUndefined();
      expect(pubRes.body.data.updatedBy).toBeUndefined();
      expect(pubRes.body.data.socialLinks.linkedin).toBe('https://www.linkedin.com/company/kalka-co');
      expect(pubRes.body.data.socialLinks.twitter).toBeUndefined();
      expect(pubRes.body.data.whatsappNumber).toBeUndefined();
    });
  });

  describe('Office Administration & Primary HQ Invariant', () => {
    it('enforces SUPER_ADMIN RBAC, rejects HQ on draft, demotes previous HQ on publish, and clears HQ when archived', async () => {
      const managerSession = await createAuthenticatedSession({ role: 'CONTENT_MANAGER' });
      const forbiddenRes = await managerSession.agent.get('/api/admin/offices');
      expect(forbiddenRes.status).toBe(403);

      const superSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      // Cannot mark draft office as Primary Headquarters
      const draftHqRes = await superSession.agent
        .post('/api/admin/offices')
        .set('Origin', 'http://localhost:3000')
        .send({
          name: 'Unpublished Branch',
          city: 'New Delhi',
          country: 'India',
          address: 'New Delhi 110001',
          isHeadquarters: true,
          status: 'draft',
        });
      expect(draftHqRes.status).toBe(422);
      expect(draftHqRes.body.error.code).toBe('INVALID_PRIMARY_OFFICE_STATE');

      // Unsafe non-map URL rejected cleanly
      const badMapRes = await superSession.agent
        .post('/api/admin/offices')
        .set('Origin', 'http://localhost:3000')
        .send({
          name: 'Bad Map Branch',
          city: 'Faridabad',
          country: 'India',
          address: 'Faridabad, Haryana 121003',
          mapUrl: 'https://malicious-tracker.example.net/steal',
          status: 'published',
        });
      expect(badMapRes.status).toBe(422);

      // Creating published HQ clears other HQ atomically
      const demoteSpy = vi
        .spyOn(Office, 'updateMany')
        .mockResolvedValue({ acknowledged: true } as any);
      vi.spyOn(Office, 'create').mockResolvedValue({
        _id: '65f1a2b3c4d5e6f7a8b9e301',
        name: 'Faridabad Headquarters',
        city: 'Faridabad',
        country: 'India',
        address: 'Faridabad, Haryana 121003',
        isHeadquarters: true,
        status: 'published',
      } as any);

      const okHqCreate = await superSession.agent
        .post('/api/admin/offices')
        .set('Origin', 'http://localhost:3000')
        .send({
          name: 'Faridabad Headquarters',
          city: 'Faridabad',
          state: 'Haryana',
          postalCode: '121003',
          country: 'India',
          address: 'Faridabad, Haryana 121003',
          mapUrl: 'https://maps.app.goo.gl/fo8sk45WeLVydMjv5?g_st=ic',
          isHeadquarters: true,
          status: 'published',
        });
      expect(okHqCreate.status).toBe(201);
      expect(demoteSpy).toHaveBeenCalledWith(
        { isHeadquarters: true },
        { $set: { isHeadquarters: false } }
      );

      // Archiving an active HQ clears isHeadquarters cleanly
      const existingHq: any = {
        _id: '65f1a2b3c4d5e6f7a8b9e301',
        name: 'Faridabad Headquarters',
        city: 'Faridabad',
        country: 'India',
        address: 'Faridabad, Haryana 121003',
        isHeadquarters: true,
        status: 'published',
        save: vi.fn(async function (this: any) {
          return this;
        }),
      };
      vi.spyOn(Office, 'findById').mockResolvedValue(existingHq);

      const archiveHqRes = await superSession.agent
        .patch('/api/admin/offices/65f1a2b3c4d5e6f7a8b9e301')
        .set('Origin', 'http://localhost:3000')
        .send({ status: 'archived' });
      expect(archiveHqRes.status).toBe(200);
      expect(existingHq.isHeadquarters).toBe(false);
      expect(existingHq.status).toBe('archived');

      // Concurrent E11000 headquarters conflict returns 409 PRIMARY_OFFICE_CONFLICT
      vi.spyOn(Office, 'create').mockRejectedValue({ code: 11000 } as any);
      const conflictHqRes = await superSession.agent
        .post('/api/admin/offices')
        .set('Origin', 'http://localhost:3000')
        .send({
          name: 'Concurrent HQ',
          city: 'Faridabad',
          country: 'India',
          address: 'Faridabad, Haryana 121003',
          isHeadquarters: true,
          status: 'published',
        });
      expect(conflictHqRes.status).toBe(409);
      expect(conflictHqRes.body.error.code).toBe('PRIMARY_OFFICE_CONFLICT');
    });
  });

  describe('Role-Aware Operational Dashboard Metrics', () => {
    it('isolates metrics per backend permissions and distinguishes unavailable queries from true zero counts', async () => {
      const hrSession = await createAuthenticatedSession({ role: 'HR_MANAGER' });
      vi.spyOn(Career, 'countDocuments').mockResolvedValue(2 as any);
      vi.spyOn(CareerApplication, 'countDocuments').mockResolvedValue(0 as any);

      const hrDash = await hrSession.agent.get('/api/admin/dashboard');
      expect(hrDash.status).toBe(200);
      expect(hrDash.body.data.metrics.careers).toMatchObject({ total: 2, published: 2, unavailable: false });
      expect(hrDash.body.data.metrics.applications).toMatchObject({ activeTotal: 0, unavailable: false });
      expect(hrDash.body.data.metrics.leads).toBeUndefined();
      expect(hrDash.body.data.metrics.users).toBeUndefined();
      expect(hrDash.body.data.metrics.content).toBeUndefined();

      // Simulate single collection count error under SUPER_ADMIN -> unavailable: true rather than fake 0
      const superSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      vi.spyOn(Service, 'countDocuments').mockRejectedValue(new Error('Count timeout'));
      vi.spyOn(Industry, 'countDocuments').mockResolvedValue(10 as any);
      vi.spyOn(CaseStudy, 'countDocuments').mockResolvedValue(4 as any);
      vi.spyOn(Blog, 'countDocuments').mockResolvedValue(3 as any);
      vi.spyOn(Client, 'countDocuments').mockResolvedValue(8 as any);
      vi.spyOn(TeamMember, 'countDocuments').mockResolvedValue(1 as any);
      vi.spyOn(Award, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(News, 'countDocuments').mockResolvedValue(2 as any);
      vi.spyOn(MediaAsset, 'countDocuments').mockResolvedValue(5 as any);
      vi.spyOn(Office, 'countDocuments').mockResolvedValue(1 as any);
      vi.spyOn(Lead, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(Career, 'countDocuments').mockResolvedValue(1 as any);
      vi.spyOn(CareerApplication, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(User, 'countDocuments').mockResolvedValue(2 as any);
      vi.spyOn(Blog, 'find').mockReturnValue({
        sort: () => ({ limit: () => ({ select: () => ({ lean: vi.fn().mockResolvedValue([]) }) }) }),
      } as any);
      vi.spyOn(Service, 'find').mockReturnValue({
        sort: () => ({ limit: () => ({ select: () => ({ lean: vi.fn().mockResolvedValue([]) }) }) }),
      } as any);
      vi.spyOn(News, 'find').mockReturnValue({
        sort: () => ({ limit: () => ({ select: () => ({ lean: vi.fn().mockResolvedValue([]) }) }) }),
      } as any);

      const superDash = await superSession.agent.get('/api/admin/dashboard');
      expect(superDash.status).toBe(200);
      expect(superDash.body.data.metrics.content.services).toMatchObject({
        total: null,
        published: null,
        unavailable: true,
      });
      expect(superDash.body.data.metrics.content.industries).toMatchObject({
        total: 10,
        unavailable: false,
      });
      expect(superDash.body.data.metrics.users).toMatchObject({ total: 2, active: 2 });
    });

    it('uses CareerApplication archived filters accurately across active, archived, mixed, empty, and RBAC scenarios', async () => {
      type SyntheticApp = { status: string; archived?: boolean };
      const evaluateCount = (records: SyntheticApp[], filter: Record<string, unknown> = {}) =>
        records.filter((doc) => {
          if (filter.status && doc.status !== filter.status) return false;
          if (filter.archived === true && doc.archived !== true) return false;
          if (
            filter.archived &&
            typeof filter.archived === 'object' &&
            '$ne' in (filter.archived as Record<string, unknown>) &&
            doc.archived === (filter.archived as Record<string, unknown>).$ne
          ) {
            return false;
          }
          if ('isArchived' in filter) {
            throw new Error('Unexpected Lead isArchived field queried on CareerApplication');
          }
          return true;
        }).length;

      let dataset: SyntheticApp[] = [];
      const countSpy = vi
        .spyOn(CareerApplication, 'countDocuments')
        .mockImplementation(((filter: Record<string, unknown> = {}) =>
          Promise.resolve(evaluateCount(dataset, filter))) as any);
      vi.spyOn(Career, 'countDocuments').mockResolvedValue(3 as any);

      // Establish HR_MANAGER session immediately before HR assertions
      const hrSession = await createAuthenticatedSession({ role: 'HR_MANAGER' });

      // 1. Empty recruitment collection
      const emptyRes = await hrSession.agent.get('/api/admin/dashboard');
      expect(emptyRes.status).toBe(200);
      expect(emptyRes.body.data.metrics.applications).toEqual({
        activeTotal: 0,
        receivedCount: 0,
        archivedTotal: 0,
        unavailable: false,
      });

      // 2. Active recruitment applications only
      dataset = [
        { status: 'RECEIVED', archived: false },
        { status: 'UNDER_REVIEW', archived: false },
      ];
      const activeOnlyRes = await hrSession.agent.get('/api/admin/dashboard');
      expect(activeOnlyRes.status).toBe(200);
      expect(activeOnlyRes.body.data.metrics.applications).toEqual({
        activeTotal: 2,
        receivedCount: 1,
        archivedTotal: 0,
        unavailable: false,
      });

      // 3. Archived recruitment applications only
      dataset = [
        { status: 'RECEIVED', archived: true },
        { status: 'SHORTLISTED', archived: true },
      ];
      const archivedOnlyRes = await hrSession.agent.get('/api/admin/dashboard');
      expect(archivedOnlyRes.status).toBe(200);
      expect(archivedOnlyRes.body.data.metrics.applications).toEqual({
        activeTotal: 0,
        receivedCount: 0,
        archivedTotal: 2,
        unavailable: false,
      });

      // 4. Mixed active, legacy missing-archived, and archived records across statuses
      dataset = [
        { status: 'RECEIVED', archived: false },
        { status: 'RECEIVED' }, // legacy missing `archived` defaults non-archived via { $ne: true }
        { status: 'UNDER_REVIEW', archived: false },
        { status: 'RECEIVED', archived: true },
        { status: 'REJECTED', archived: true },
      ];
      const mixedRes = await hrSession.agent.get('/api/admin/dashboard');
      expect(mixedRes.status).toBe(200);
      expect(mixedRes.body.data.metrics.applications).toEqual({
        activeTotal: 3,
        receivedCount: 2,
        archivedTotal: 2,
        unavailable: false,
      });
      expect(countSpy).toHaveBeenCalledWith({ archived: { $ne: true } });
      expect(countSpy).toHaveBeenCalledWith({ status: 'RECEIVED', archived: { $ne: true } });
      expect(countSpy).toHaveBeenCalledWith({ archived: true });

      // 5. SUPER_ADMIN also receives accurate counts while Lead metrics preserve `isArchived`
      const leadCountSpy = vi.spyOn(Lead, 'countDocuments').mockResolvedValue(1 as any);
      vi.spyOn(Service, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(Industry, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(CaseStudy, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(Blog, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(Client, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(TeamMember, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(Award, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(News, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(MediaAsset, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(Office, 'countDocuments').mockResolvedValue(0 as any);
      vi.spyOn(User, 'countDocuments').mockResolvedValue(1 as any);
      vi.spyOn(Blog, 'find').mockReturnValue({
        sort: () => ({ limit: () => ({ select: () => ({ lean: vi.fn().mockResolvedValue([]) }) }) }),
      } as any);
      vi.spyOn(Service, 'find').mockReturnValue({
        sort: () => ({ limit: () => ({ select: () => ({ lean: vi.fn().mockResolvedValue([]) }) }) }),
      } as any);
      vi.spyOn(News, 'find').mockReturnValue({
        sort: () => ({ limit: () => ({ select: () => ({ lean: vi.fn().mockResolvedValue([]) }) }) }),
      } as any);

      const superSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      const superMixedRes = await superSession.agent.get('/api/admin/dashboard');
      expect(superMixedRes.status).toBe(200);
      expect(superMixedRes.body.data.metrics.applications).toEqual({
        activeTotal: 3,
        receivedCount: 2,
        archivedTotal: 2,
        unavailable: false,
      });
      expect(leadCountSpy).toHaveBeenCalledWith({ isArchived: { $ne: true } });
      expect(leadCountSpy).toHaveBeenCalledWith({ isArchived: true });

      // 6. RBAC isolation: EDITOR and LEAD_MANAGER lack `applications:view`
      const editorSession = await createAuthenticatedSession({ role: 'EDITOR' });
      const editorDash = await editorSession.agent.get('/api/admin/dashboard');
      expect(editorDash.status).toBe(200);
      expect(editorDash.body.data.metrics.applications).toBeUndefined();

      const leadMgrSession = await createAuthenticatedSession({ role: 'LEAD_MANAGER' });
      const leadMgrDash = await leadMgrSession.agent.get('/api/admin/dashboard');
      expect(leadMgrDash.status).toBe(200);
      expect(leadMgrDash.body.data.metrics.applications).toBeUndefined();
      expect(leadMgrDash.body.data.metrics.leads).toBeDefined();
    });
  });

  describe('User Governance Security & Lead Assignment/Archival', () => {
    it('enforces self-protection and last-SUPER_ADMIN protection on user updates', async () => {
      const editorSession = await createAuthenticatedSession({ role: 'EDITOR' });
      const editorUsersRes = await editorSession.agent.get('/api/admin/users');
      expect(editorUsersRes.status).toBe(403);

      const adminId = '507f1f77bcf86cd799439011';
      const superSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN', userId: adminId });

      // Prevent self-demotion & self-deactivation
      vi.spyOn(User, 'findById').mockImplementation((idArg: any) => {
        // authenticate() expects direct Promise<IUser>; updateAdminUser uses .select().lean()
        if (String(idArg) === adminId) {
          const doc: any = {
            _id: adminId,
            id: adminId,
            email: 'super_admin@kalka.co',
            name: 'Primary Super Admin',
            role: 'SUPER_ADMIN',
            active: true,
            select: () => ({ lean: () => Promise.resolve(doc) }),
          };
          return doc;
        }
        return { select: () => ({ lean: () => Promise.resolve(null) }) } as any;
      });

      const selfDemote = await superSession.agent
        .patch(`/api/admin/users/${adminId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ role: 'EDITOR' });
      expect(selfDemote.status).toBe(409);
      expect(selfDemote.body.error.code).toBe('CANNOT_DEMOTE_SELF');

      const selfDeactivate = await superSession.agent
        .patch(`/api/admin/users/${adminId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ active: false });
      expect(selfDeactivate.status).toBe(409);
      expect(selfDeactivate.body.error.code).toBe('CANNOT_DEACTIVATE_SELF');

      // Unexpected field & invalid role rejected
      const badRoleRes = await superSession.agent
        .patch(`/api/admin/users/${adminId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ role: 'ROOT_HACKER' });
      expect(badRoleRes.status).toBe(422);

      // Concurrent-safe policy disables SUPER_ADMIN demotion/deactivation on OTHER SUPER_ADMIN accounts via HTTP API
      const otherSuperId = '65f1a2b3c4d5e6f7a8b9f999';
      const regularEditorId = '65f1a2b3c4d5e6f7a8b9f888';
      vi.spyOn(User, 'findById').mockImplementation((idArg: any) => {
        if (String(idArg) === adminId) {
          return Promise.resolve({
            _id: adminId,
            id: adminId,
            email: 'super_admin@kalka.co',
            name: 'Primary Super Admin',
            role: 'SUPER_ADMIN',
            active: true,
          }) as any;
        }
        if (String(idArg) === otherSuperId) {
          return {
            select: () => ({
              lean: () =>
                Promise.resolve({
                  _id: otherSuperId,
                  email: 'other@kalka.co',
                  name: 'Other Super',
                  role: 'SUPER_ADMIN',
                  active: true,
                }),
            }),
          } as any;
        }
        return {
          select: () => ({
            lean: () =>
              Promise.resolve({
                _id: regularEditorId,
                email: 'editor@kalka.co',
                name: 'Editorial Staff',
                role: 'EDITOR',
                active: true,
              }),
          }),
        } as any;
      });

      const superDemoteAttempt = await superSession.agent
        .patch(`/api/admin/users/${otherSuperId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ role: 'CONTENT_MANAGER' });
      expect(superDemoteAttempt.status).toBe(409);
      expect(superDemoteAttempt.body.error.code).toBe('SUPER_ADMIN_MUTATION_DISABLED');

      const superDeactivateAttempt = await superSession.agent
        .patch(`/api/admin/users/${otherSuperId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ active: false });
      expect(superDeactivateAttempt.status).toBe(409);
      expect(superDeactivateAttempt.body.error.code).toBe('SUPER_ADMIN_MUTATION_DISABLED');

      // Non-SUPER_ADMIN governance update succeeds cleanly and excludes googleId
      vi.spyOn(User, 'findOneAndUpdate').mockReturnValue({
        select: () => ({
          lean: vi.fn().mockResolvedValue({
            _id: regularEditorId,
            email: 'editor@kalka.co',
            name: 'Editorial Staff',
            role: 'CONTENT_MANAGER',
            active: true,
          }),
        }),
      } as any);
      const validRoleUpdate = await superSession.agent
        .patch(`/api/admin/users/${regularEditorId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ role: 'CONTENT_MANAGER' });
      expect(validRoleUpdate.status).toBe(200);
      expect(validRoleUpdate.body.data.googleId).toBeUndefined();

      // Existing session reflects DB role demotion or deactivation on next request
      vi.spyOn(User, 'findById').mockResolvedValueOnce({
        _id: adminId,
        id: adminId,
        email: 'demoted@kalka.co',
        name: 'Demoted Session User',
        role: 'EDITOR',
        active: true,
      } as any);
      const staleRoleRes = await superSession.agent.get('/api/admin/settings');
      expect(staleRoleRes.status).toBe(403);

      vi.spyOn(User, 'findById').mockResolvedValueOnce({
        _id: adminId,
        id: adminId,
        email: 'disabled@kalka.co',
        name: 'Disabled Session User',
        role: 'SUPER_ADMIN',
        active: false,
      } as any);
      const disabledSessionRes = await superSession.agent.get('/api/admin/users');
      expect(disabledSessionRes.status).toBe(403);
      expect(disabledSessionRes.body.error.code).toBe('ACCOUNT_DISABLED');
    });

    it('validates lead assignee eligibility, exposes minimal /leads/assignees list, and supports archive/restore without exposing SUPER_ADMIN delete', async () => {
      const leadMgrSession = await createAuthenticatedSession({ role: 'LEAD_MANAGER' });

      vi.spyOn(User, 'find').mockReturnValue({
        select: () => ({
          sort: () => ({
            lean: vi.fn().mockResolvedValue([
              { _id: '65f1a2b3c4d5e6f7a8b9a111', name: 'Lead Desk Partner', role: 'LEAD_MANAGER' },
            ]),
          }),
        }),
      } as any);

      const assigneesRes = await leadMgrSession.agent.get('/api/admin/leads/assignees');
      expect(assigneesRes.status).toBe(200);
      expect(assigneesRes.body.data[0]).toEqual({
        _id: '65f1a2b3c4d5e6f7a8b9a111',
        name: 'Lead Desk Partner',
        role: 'LEAD_MANAGER',
      });
      expect(assigneesRes.body.data[0].email).toBeUndefined();

      const leadId = '65f1a2b3c4d5e6f7a8b9b222';
      const leadDoc: any = {
        _id: leadId,
        fullName: 'Aarav Mehta',
        email: 'aarav@example.in',
        company: 'Enterprise Group',
        status: 'NEW',
        priority: 'MEDIUM',
        isArchived: false,
        notes: [{ content: 'Initial briefing note', author: 'Desk' }],
        save: vi.fn(async function (this: any) {
          return this;
        }),
      };

      // Reject assigning lead to inactive or ineligible (EDITOR) account
      const editorTargetId = '65f1a2b3c4d5e6f7a8b9c333';
      vi.spyOn(Lead, 'findById').mockResolvedValue(leadDoc);
      vi.spyOn(User, 'findById').mockImplementation((idArg: any) => {
        if (String(idArg) === editorTargetId) {
          return {
            select: () => ({
              lean: vi.fn().mockResolvedValue({
                _id: editorTargetId,
                active: true,
                role: 'EDITOR',
              }),
            }),
          } as any;
        }
        return Promise.resolve({
          _id: '507f1f77bcf86cd799439011',
          id: '507f1f77bcf86cd799439011',
          email: 'lead_manager@kalka.co',
          role: 'LEAD_MANAGER',
          active: true,
        }) as any;
      });

      const ineligibleRes = await leadMgrSession.agent
        .patch(`/api/admin/leads/${leadId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ assignedTo: editorTargetId });
      expect(ineligibleRes.status).toBe(422);
      expect(ineligibleRes.body.error.code).toBe('ASSIGNEE_INELIGIBLE');

      // Archive and restore preserve notes & history
      vi.spyOn(Lead, 'findById').mockImplementation((idArg: any) => {
        if (String(idArg) === leadId) {
          leadDoc.populate = () => ({
            lean: vi.fn(async () => ({ ...leadDoc })),
          });
          return leadDoc;
        }
        return null as any;
      });

      const archiveRes = await leadMgrSession.agent
        .patch(`/api/admin/leads/${leadId}/archive`)
        .set('Origin', 'http://localhost:3000')
        .send({ archived: true });
      expect(archiveRes.status).toBe(200);
      expect(archiveRes.body.data.isArchived).toBe(true);
      expect(archiveRes.body.data.notes).toHaveLength(1);

      // Archived lead is read-only for triage edits until restored cleanly via /archive { archived: false }
      const archivedEditAttempt = await leadMgrSession.agent
        .patch(`/api/admin/leads/${leadId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ status: 'QUALIFIED' });
      expect(archivedEditAttempt.status).toBe(409);
      expect(archivedEditAttempt.body.error.code).toBe('LEAD_ARCHIVED');

      const restoreRes = await leadMgrSession.agent
        .patch(`/api/admin/leads/${leadId}/archive`)
        .set('Origin', 'http://localhost:3000')
        .send({ archived: false });
      expect(restoreRes.status).toBe(200);
      expect(restoreRes.body.data.isArchived).toBe(false);

      // LEAD_MANAGER remains blocked from permanent lead deletion (SUPER_ADMIN only)
      const deleteAttempt = await leadMgrSession.agent
        .delete(`/api/admin/leads/${leadId}`)
        .set('Origin', 'http://localhost:3000');
      expect(deleteAttempt.status).toBe(403);
    });
  });
});
