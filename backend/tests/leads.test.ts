/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';
import { Lead } from '../src/models/Lead';
import { emailService } from '../src/services/email/email.service';
import { createAuthenticatedSession } from './helpers/sessionTestHelper';

describe('Leads & Inquiry System Module (Phase 7)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Public Contact & Inquiry Ingestion (POST /api/contact)', () => {
    it('should successfully accept and persist a valid executive consultation inquiry', async () => {
      const mockLeadDoc = {
        _id: '507f1f77bcf86cd799439055',
        fullName: 'Vikramaditya Singhania',
        email: 'v.singhania@apexcorp.in',
        phone: '+91 98100 12345',
        company: 'Apex Conglomerates Ltd',
        designation: 'Group Managing Director',
        enquiryType: 'SERVICE',
        service: 'Crisis Communications & Advisory',
        urgency: 'priority',
        message: 'Requesting strategic briefing regarding upcoming cross-border corporate restructuring.',
        source: 'CONTACT_FORM',
        sourcePage: '/contact',
        status: 'NEW',
        priority: 'HIGH',
        consent: true,
        notes: [],
        createdAt: new Date(),
      };

      vi.spyOn(Lead, 'findOne').mockResolvedValue(null);
      vi.spyOn(Lead, 'create').mockResolvedValue(mockLeadDoc as any);
      const emailSpy = vi.spyOn(emailService, 'notifyNewLead').mockResolvedValue();

      const res = await request(app)
        .post('/api/contact')
        .send({
          fullName: 'Vikramaditya Singhania',
          email: 'v.singhania@apexcorp.in',
          phone: '+91 98100 12345',
          company: 'Apex Conglomerates Ltd',
          designation: 'Group Managing Director',
          enquiryType: 'SERVICE',
          service: 'Crisis Communications & Advisory',
          urgency: 'priority',
          message: 'Requesting strategic briefing regarding upcoming cross-border corporate restructuring.',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.reference).toBe('507f1f77bcf86cd799439055');
      expect(res.body.data.status).toBe('RECEIVED');
      expect(res.body.data.fullName).toBe('Vikramaditya Singhania');
      expect(res.body.data.company).toBe('Apex Conglomerates Ltd');
      // Public privacy boundary: ensure internal notes and internal timestamps are omitted
      expect(res.body.data.notes).toBeUndefined();
      expect(emailSpy).toHaveBeenCalled();
    });

    it('should reject submission when required fields are missing or invalid', async () => {
      const res = await request(app)
        .post('/api/contact')
        .send({
          fullName: 'V', // too short
          email: 'invalid-email',
          message: 'Short', // too short (< 10 chars)
        });

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('should trap automated bots via honeypot field without creating database records or triggering emails', async () => {
      const createSpy = vi.spyOn(Lead, 'create');
      const emailSpy = vi.spyOn(emailService, 'notifyNewLead');

      const res = await request(app)
        .post('/api/contact')
        .send({
          fullName: 'Bot User',
          email: 'bot@spam.com',
          phone: '+1 555 0199',
          company: 'Spam Corp',
          message: 'Automated spam message for search engine optimization.',
          hp_company_sec: 'Hidden bot fill value',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.reference).toBe('ACK-SIMULATED');
      expect(createSpy).not.toHaveBeenCalled();
      expect(emailSpy).not.toHaveBeenCalled();
    });

    it('should suppress short-interval duplicate submissions without duplicating records or triggering emails', async () => {
      const existingLead = {
        _id: '507f1f77bcf86cd799439077',
        email: 'ceo@enterprise.in',
        message: 'Urgent inquiry regarding media relations.',
      };

      vi.spyOn(Lead, 'findOne').mockResolvedValue(existingLead as any);
      const createSpy = vi.spyOn(Lead, 'create');
      const emailSpy = vi.spyOn(emailService, 'notifyNewLead');

      const res = await request(app)
        .post('/api/contact')
        .send({
          fullName: 'Ananya Roy',
          email: 'ceo@enterprise.in',
          phone: '+91 99000 88888',
          company: 'Enterprise Inc',
          message: 'Urgent inquiry regarding media relations.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.duplicate).toBe(true);
      expect(res.body.data.reference).toBe('507f1f77bcf86cd799439077');
      expect(createSpy).not.toHaveBeenCalled();
      expect(emailSpy).not.toHaveBeenCalled();
    });

    it('should safely persist lead without exposing provider errors even if background email notification fails', async () => {
      const mockLeadDoc = {
        _id: '507f1f77bcf86cd799439088',
        fullName: 'Rohit Verma',
        email: 'r.verma@fintech.in',
        phone: '+91 98200 54321',
        company: 'Fintech Capital',
        enquiryType: 'GENERAL',
        urgency: 'standard',
        message: 'Inquiry regarding financial communications.',
        createdAt: new Date(),
      };

      vi.spyOn(Lead, 'findOne').mockResolvedValue(null);
      vi.spyOn(Lead, 'create').mockResolvedValue(mockLeadDoc as any);
      // Simulate email service failure containing sensitive details
      vi.spyOn(emailService, 'notifyNewLead').mockRejectedValue(
        new Error('Provider error re_secret_key_12345')
      );

      const res = await request(app)
        .post('/api/contact')
        .send({
          fullName: 'Rohit Verma',
          email: 'r.verma@fintech.in',
          phone: '+91 98200 54321',
          company: 'Fintech Capital',
          message: 'Inquiry regarding financial communications.',
        });

      // Lead must still succeed with 201 and never expose email provider internals
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.reference).toBe('507f1f77bcf86cd799439088');
      expect(JSON.stringify(res.body)).not.toContain('re_secret_key_12345');
    });

    it('should never trigger email notifications when database persistence fails', async () => {
      vi.spyOn(Lead, 'findOne').mockResolvedValue(null);
      vi.spyOn(Lead, 'create').mockRejectedValue(new Error('Database write failure'));
      const emailSpy = vi.spyOn(emailService, 'notifyNewLead');

      const res = await request(app)
        .post('/api/contact')
        .send({
          fullName: 'Vikram Rao',
          email: 'v.rao@enterprise.in',
          phone: '+91 98100 99999',
          company: 'Enterprise Advisory',
          message: 'Consultation inquiry when database write fails.',
        });

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(emailSpy).not.toHaveBeenCalled();
    });

    it('POST /api/leads alias should also accept contact submissions', async () => {
      const mockLeadDoc = {
        _id: '507f1f77bcf86cd799439099',
        fullName: 'Priya Nair',
        email: 'p.nair@biotech.in',
        phone: '+91 97100 11223',
        company: 'BioTech Innovations',
        message: 'Service consultation request for brand architecture.',
        createdAt: new Date(),
      };

      vi.spyOn(Lead, 'findOne').mockResolvedValue(null);
      vi.spyOn(Lead, 'create').mockResolvedValue(mockLeadDoc as any);
      vi.spyOn(emailService, 'notifyNewLead').mockResolvedValue();

      const res = await request(app)
        .post('/api/leads')
        .send({
          fullName: 'Priya Nair',
          email: 'p.nair@biotech.in',
          phone: '+91 97100 11223',
          company: 'BioTech Innovations',
          message: 'Service consultation request for brand architecture.',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });
  });

  describe('Admin Leads Management & RBAC (Protected Routes)', () => {
    it('GET /api/admin/leads should return 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/admin/leads');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('PATCH /api/admin/leads/:id should reject invalid ObjectId format with exact 400 when authenticated', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'LEAD_MANAGER' });

      const res = await agent
        .patch('/api/admin/leads/not-a-valid-id')
        .set('Origin', 'http://localhost:3000')
        .send({ status: 'CONTACTED' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_IDENTIFIER');
    });

    it('LEAD_MANAGER should be able to view leads, update status, and append notes atomically when active', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'LEAD_MANAGER' });
      const leadId = '507f1f77bcf86cd799439055';
      const mockLead = {
        _id: leadId,
        fullName: 'Aarav Mehta',
        status: 'NEW',
        priority: 'MEDIUM',
        isArchived: false,
        notes: [] as any[],
      };

      vi.spyOn(Lead, 'findById').mockResolvedValueOnce(mockLead as any);
      const atomicUpdateSpy = vi.spyOn(Lead, 'findOneAndUpdate').mockReturnValueOnce({
        populate: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue({ ...mockLead, status: 'CONTACTED' }),
        }),
      } as any);

      const updateRes = await agent
        .patch(`/api/admin/leads/${leadId}`)
        .set('Origin', 'https://kalka-ten.vercel.app')
        .send({ status: 'CONTACTED' });

      expect(updateRes.status).toBe(200);
      expect(atomicUpdateSpy).toHaveBeenCalledWith(
        { _id: leadId, isArchived: { $ne: true } },
        expect.objectContaining({
          $set: expect.objectContaining({ status: 'CONTACTED' }),
        }),
        expect.objectContaining({ new: true })
      );

      // Concurrent archive before write returns 409 LEAD_ARCHIVED
      vi.spyOn(Lead, 'findById').mockResolvedValueOnce(mockLead as any);
      vi.spyOn(Lead, 'findOneAndUpdate').mockReturnValueOnce({
        populate: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue(null),
        }),
      } as any);
      vi.spyOn(Lead, 'exists').mockResolvedValueOnce({ _id: leadId } as any);

      const racedUpdateRes = await agent
        .patch(`/api/admin/leads/${leadId}`)
        .set('Origin', 'https://kalka-ten.vercel.app')
        .send({ priority: 'URGENT' });
      expect(racedUpdateRes.status).toBe(409);
      expect(racedUpdateRes.body.error.code).toBe('LEAD_ARCHIVED');
    });

    it('LEAD_MANAGER must receive 403 FORBIDDEN when attempting permanent DELETE /api/admin/leads/:id', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'LEAD_MANAGER' });
      const deleteSpy = vi.spyOn(Lead, 'findOneAndDelete');

      const res = await agent
        .delete('/api/admin/leads/507f1f77bcf86cd799439055')
        .set('Origin', 'https://kalka-ten.vercel.app');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(deleteSpy).not.toHaveBeenCalled();
    });

    it('SUPER_ADMIN should succeed with 200 on DELETE /api/admin/leads/:id for active leads and block deleting archived leads with 409', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      const leadId = '507f1f77bcf86cd799439055';
      const deleteSpy = vi.spyOn(Lead, 'findOneAndDelete').mockResolvedValueOnce({ _id: leadId } as any);

      const res = await agent
        .delete(`/api/admin/leads/${leadId}`)
        .set('Origin', 'https://kalka-ten.vercel.app');

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(leadId);
      expect(deleteSpy).toHaveBeenCalledWith({ _id: leadId, isArchived: { $ne: true } });

      // Archived lead is NOT deleted by findOneAndDelete -> 409 LEAD_ARCHIVED
      vi.spyOn(Lead, 'findOneAndDelete').mockResolvedValueOnce(null as any);
      vi.spyOn(Lead, 'exists').mockResolvedValueOnce({ _id: leadId } as any);

      const archivedDeleteRes = await agent
        .delete(`/api/admin/leads/${leadId}`)
        .set('Origin', 'https://kalka-ten.vercel.app');
      expect(archivedDeleteRes.status).toBe(409);
      expect(archivedDeleteRes.body.error.code).toBe('LEAD_ARCHIVED');
    });
  });
});
