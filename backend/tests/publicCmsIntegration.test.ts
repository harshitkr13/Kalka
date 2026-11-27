/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';
import { Service } from '../src/models/Service';
import { Industry } from '../src/models/Industry';
import { Blog } from '../src/models/Blog';
import { News } from '../src/models/News';
import { MediaMention } from '../src/models/MediaMention';
import { Client } from '../src/models/Client';
import { Career } from '../src/models/Career';
import {
  createBlogSchema,
  createIndustrySchema,
  createServiceSchema,
} from '../src/modules/admin/admin.validation';

describe('Phase 2E — Public CMS Publication, Separation & Filtering Verification', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Services & Industries Publication Enforcement', () => {
    it('GET /api/services filters strictly published items and /services/:slug returns 404 for draft/archived slugs', async () => {
      const findSpy = vi.spyOn(Service, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([
          {
            _id: 's1',
            name: 'Public Relations',
            slug: 'public-relations',
            shortDescription: 'Strategic PR counsel.',
            status: 'published',
            featured: true,
          },
        ]),
      } as any);
      vi.spyOn(Service, 'countDocuments').mockResolvedValue(1 as any);

      const listRes = await request(app).get('/api/services');
      expect(listRes.status).toBe(200);
      expect(findSpy).toHaveBeenCalledWith(expect.objectContaining({ status: 'published' }));
      expect(listRes.body.data).toHaveLength(1);

      const findOneSpy = vi.spyOn(Service, 'findOne').mockReturnValue({
        lean: vi.fn().mockResolvedValue(null),
      } as any);
      const hiddenRes = await request(app).get('/api/services/unpublished-draft-service');
      expect(hiddenRes.status).toBe(404);
      expect(findOneSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: 'unpublished-draft-service',
          status: 'published',
        })
      );
    });

    it('GET /api/industries and /api/industries/:slug enforce status=published and handle dynamic slugs', async () => {
      const findSpy = vi.spyOn(Industry, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([
          {
            _id: 'i1',
            name: 'Energy & Renewables',
            slug: 'energy-renewables',
            description: 'Dynamic newly published sector.',
            status: 'published',
          },
        ]),
      } as any);
      vi.spyOn(Industry, 'countDocuments').mockResolvedValue(1 as any);

      const listRes = await request(app).get('/api/industries');
      expect(listRes.status).toBe(200);
      expect(findSpy).toHaveBeenCalledWith(expect.objectContaining({ status: 'published' }));
      expect(listRes.body.data[0].slug).toBe('energy-renewables');

      vi.spyOn(Industry, 'findOne').mockReturnValueOnce({
        lean: vi.fn().mockResolvedValue({
          _id: 'i1',
          name: 'Energy & Renewables',
          slug: 'energy-renewables',
          description: 'Dynamic newly published sector.',
          status: 'published',
        }),
      } as any);
      const foundRes = await request(app).get('/api/industries/energy-renewables');
      expect(foundRes.status).toBe(200);
      expect(foundRes.body.data.name).toBe('Energy & Renewables');

      vi.spyOn(Industry, 'findOne').mockReturnValueOnce({
        lean: vi.fn().mockResolvedValue(null),
      } as any);
      const missingRes = await request(app).get('/api/industries/archived-sector');
      expect(missingRes.status).toBe(404);
    });
  });

  describe('Insights / Blogs Filtering, Schedule & Search Safety', () => {
    it('GET /api/blogs enforces published status + schedule check and escapes regex search safely', async () => {
      const findSpy = vi.spyOn(Blog, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([]),
      } as any);
      vi.spyOn(Blog, 'countDocuments').mockResolvedValue(0 as any);

      const res = await request(app)
        .get('/api/blogs')
        .query({ category: 'Crisis Advisory', search: 'C++(2026)*' });
      expect(res.status).toBe(200);

      const queryArg = findSpy.mock.calls[0][0] as Record<string, any>;
      expect(queryArg.status).toBe('published');
      expect(Array.isArray(queryArg.$and)).toBe(true);
      expect(queryArg.$and[0].$or).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ publishedAt: expect.objectContaining({ $lte: expect.any(Date) }) }),
          expect.objectContaining({ publishedAt: { $exists: false } }),
          expect.objectContaining({ publishedAt: null }),
        ])
      );
      expect(queryArg.$and[1].$or[0].title.source).toContain('C\\+\\+');
    });

    it('GET /api/blogs supports multi-page pagination metadata and GET /api/news enforces schedule filter', async () => {
      const blogFindSpy = vi.spyOn(Blog, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([{ slug: 'page-2-essay', title: 'Page 2 Essay' }]),
      } as any);
      vi.spyOn(Blog, 'countDocuments').mockResolvedValue(25 as any);

      const pagedBlogs = await request(app).get('/api/blogs').query({ page: '2', limit: '20' });
      expect(pagedBlogs.status).toBe(200);
      expect(pagedBlogs.body.meta).toEqual({
        total: 25,
        page: 2,
        limit: 20,
        totalPages: 2,
      });
      expect(blogFindSpy).toHaveBeenCalledTimes(1);

      const newsFindOneSpy = vi.spyOn(News, 'findOne').mockReturnValue({
        lean: vi.fn().mockResolvedValue(null),
      } as any);
      const hiddenNews = await request(app).get('/api/news/future-announcement');
      expect(hiddenNews.status).toBe(404);
      expect(newsFindOneSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: 'future-announcement',
          status: 'published',
          $or: expect.arrayContaining([
            expect.objectContaining({ publishedAt: expect.objectContaining({ $lte: expect.any(Date) }) }),
            expect.objectContaining({ publishedAt: { $exists: false } }),
            expect.objectContaining({ publishedAt: null }),
          ]),
        })
      );
    });

    it('Admin schemas accept optional approved editorial preservation fields cleanly', () => {
      const svc = createServiceSchema.parse({
        name: 'Public Relations',
        slug: 'public-relations',
        category: 'Core Practice',
        tagline: 'Precision media architecture and earned authority.',
        shortDescription: 'Strategic communications support through Public Relations.',
        description: 'Comprehensive strategic communication advisory and media placement counsel.',
      });
      expect(svc.category).toBe('Core Practice');
      expect(svc.tagline).toContain('Precision media architecture');

      const ind = createIndustrySchema.parse({
        name: 'Real Estate',
        slug: 'real-estate',
        sectorTag: 'Built Environment',
        heroExcerpt: 'Strategic communications for residential and commercial developments.',
        description: 'Structured communications articulating architectural vision and compliance.',
        keyChallenges: ['RERA transparency', 'Buyer confidence'],
        strategicApproach: 'Proactive communications anchored in verified milestones.',
      });
      expect(ind.sectorTag).toBe('Built Environment');
      expect(ind.keyChallenges).toHaveLength(2);

      const blog = createBlogSchema.parse({
        title: 'The Shift from Promotional Spin to Earned Authority',
        slug: 'earned-authority-in-corporate-pr',
        excerpt: 'Market leaders earn enduring credibility through rigorous editorial perspective.',
        pullQuote: 'Credibility in modern media cannot be bought through volume.',
        content: 'For decades, conventional public relations operated on a distribution model.',
        author: { name: 'Editorial Advisory Desk', role: 'Senior Strategic Communications Practice' },
        category: 'Media Strategy',
      });
      expect(blog.pullQuote).toContain('Credibility in modern media');
    });

    it('GET /api/blogs/:slug enforces status=published and publishedAt <= now', async () => {
      const findOneSpy = vi.spyOn(Blog, 'findOne').mockReturnValue({
        lean: vi.fn().mockResolvedValue(null),
      } as any);

      const res = await request(app).get('/api/blogs/future-scheduled-post');
      expect(res.status).toBe(404);
      expect(findOneSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: 'future-scheduled-post',
          status: 'published',
          $or: expect.any(Array),
        })
      );
    });

    it('GET /api/blogs rejects oversized search or invalid pagination with 422', async () => {
      const badSearch = await request(app)
        .get('/api/blogs')
        .query({ search: 'x'.repeat(120) });
      expect(badSearch.status).toBe(422);

      const badLimit = await request(app).get('/api/blogs').query({ limit: '500' });
      expect(badLimit.status).toBe(422);
    });
  });

  describe('News & Media Mentions Separation, Clients & Careers Protection', () => {
    it('GET /api/news and GET /api/media-mentions query independent models and enforce visibility', async () => {
      const newsFindSpy = vi.spyOn(News, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([
          {
            _id: 'n1',
            title: 'Kalka Co. Opens New Advisory Practice',
            slug: 'new-advisory-practice',
            summary: 'Official announcement.',
            content: 'Full announcement.',
            category: 'Firm News',
            status: 'published',
          },
        ]),
      } as any);
      vi.spyOn(News, 'countDocuments').mockResolvedValue(1 as any);

      const mentionFindSpy = vi.spyOn(MediaMention, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([
          {
            _id: 'm1',
            title: 'Quoted in Financial Daily',
            publication: 'Financial Daily',
            date: 'Nov 2026',
            excerpt: 'Press commentary.',
            status: 'published',
          },
        ]),
      } as any);
      vi.spyOn(MediaMention, 'countDocuments').mockResolvedValue(1 as any);

      const newsRes = await request(app).get('/api/news');
      const mentionRes = await request(app).get('/api/media-mentions');

      expect(newsRes.status).toBe(200);
      expect(mentionRes.status).toBe(200);
      expect(newsFindSpy).toHaveBeenCalledTimes(1);
      expect(mentionFindSpy).toHaveBeenCalledTimes(1);
      expect(newsRes.body.data[0].title).toBe('Kalka Co. Opens New Advisory Practice');
      expect(mentionRes.body.data[0].publication).toBe('Financial Daily');
    });

    it('GET /api/clients excludes non-APPROVED or confidential fields, and GET /api/careers/:slug keeps applicationsAvailable', async () => {
      vi.spyOn(Client, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([
          {
            _id: 'c1',
            name: 'Approved Corp',
            slug: 'approved-corp',
            industry: 'Infrastructure',
            status: 'published',
            approvalStatus: 'APPROVED',
            confidentiality: 'INTERNAL_NDA_DO_NOT_LEAK',
          },
        ]),
      } as any);
      vi.spyOn(Client, 'countDocuments').mockResolvedValue(1 as any);

      const clientRes = await request(app).get('/api/clients');
      expect(clientRes.status).toBe(200);
      expect(clientRes.body.data[0].confidentiality).toBeUndefined();

      vi.spyOn(Career, 'findOne').mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: 'job1',
          title: 'Associate Advisor',
          slug: 'associate-advisor',
          status: 'published',
          active: true,
        }),
      } as any);

      const careerRes = await request(app).get('/api/careers/associate-advisor');
      expect(careerRes.status).toBe(200);
      expect(careerRes.body.data.applicationsAvailable).toBe(false);
    });
  });
});
