/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';
import { Service } from '../src/models/Service';
import { Blog } from '../src/models/Blog';
import { Category } from '../src/models/Category';
import { createAuthenticatedSession } from './helpers/sessionTestHelper';

describe('Admin CMS Content Management Module', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Authentication & Authorization Boundaries', () => {
    it('GET /api/admin/services should return 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/admin/services');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('GET /api/admin/services should return exact 403 for authenticated role without content:view', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'LEAD_MANAGER' });

      const res = await agent.get('/api/admin/services');
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('Services CMS CRUD', () => {
    it('POST /api/admin/services should reject duplicate slugs with exact 409', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      vi.spyOn(Service, 'findOne').mockResolvedValue({
        _id: '507f1f77bcf86cd799439022',
        slug: 'existing-service',
      } as any);

      const res = await agent
        .post('/api/admin/services')
        .set('Origin', 'http://localhost:3000')
        .send({
          name: 'Test Service',
          slug: 'existing-service',
          shortDescription: 'Valid short description for testing.',
          description: 'Valid full description for testing purposes.',
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('DUPLICATE_SLUG');
    });

    it('GET /api/admin/services/:id should reject invalid ObjectId with exact 400', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      const res = await agent.get('/api/admin/services/not-a-valid-id');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_IDENTIFIER');
    });
  });

  describe('Categories Deletion Safety', () => {
    it('Category deletion should be blocked with exact 400 if referenced by existing articles', async () => {
      const catId = '507f1f77bcf86cd799439033';
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      vi.spyOn(Category, 'findById').mockResolvedValue({
        _id: catId,
        name: 'Corporate Strategy',
        slug: 'corporate-strategy',
      } as any);

      // Simulate 3 referencing blogs
      vi.spyOn(Blog, 'countDocuments').mockResolvedValue(3 as any);

      const res = await agent
        .delete(`/api/admin/categories/${catId}`)
        .set('Origin', 'https://kalka-ten.vercel.app');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('CATEGORY_IN_USE');
    });
  });

  describe('Public vs CMS Draft Isolation', () => {
    it('Public GET /api/services should only return published records', async () => {
      const mockServices = [
        { name: 'Published Service', slug: 'pub-svc', status: 'published' },
      ];

      vi.spyOn(Service, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue(mockServices),
      } as any);
      vi.spyOn(Service, 'countDocuments').mockResolvedValue(1);

      const res = await request(app).get('/api/services');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(1);
      expect(res.body.data[0].status).toBe('published');
    });
  });
});
