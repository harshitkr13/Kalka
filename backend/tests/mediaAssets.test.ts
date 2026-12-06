/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';
import { envSchema } from '../src/config/env';
import { MediaAsset } from '../src/models/MediaAsset';
import { Service } from '../src/models/Service';
import { Industry } from '../src/models/Industry';
import { CaseStudy } from '../src/models/CaseStudy';
import { Blog } from '../src/models/Blog';
import { Client } from '../src/models/Client';
import { TeamMember } from '../src/models/TeamMember';
import { Award } from '../src/models/Award';
import { MediaMention } from '../src/models/MediaMention';
import { News } from '../src/models/News';
import { Gallery } from '../src/models/Gallery';
import { Settings } from '../src/models/Settings';
import {
  MAX_MEDIA_IMAGE_BYTES,
  validateUploadedPublicImage,
} from '../src/utils/imageValidation';
import {
  __resetMemoryMediaStoreForTests,
  __setPublicMediaStorageProviderForTests,
  PublicMediaStorageProvider,
} from '../src/services/storage/publicMediaStorage.service';
import { AppError } from '../src/utils/appError';
import { createAuthenticatedSession } from './helpers/sessionTestHelper';

function createMinimalValidPng(width = 800, height = 600, opts: { apng?: boolean } = {}): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const makeChunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    return Buffer.concat([len, typeBuf, data, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB color type

  const chunks: Buffer[] = [sig, makeChunk('IHDR', ihdr)];
  if (opts.apng) {
    const actl = Buffer.alloc(8);
    actl.writeUInt32BE(2, 0);
    chunks.push(makeChunk('acTL', actl));
  }
  chunks.push(makeChunk('IDAT', Buffer.from([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01])));
  chunks.push(makeChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

function createMinimalValidJpeg(width = 1200, height = 630): Buffer {
  const soi = Buffer.from([0xff, 0xd8]);
  // SOF0 marker: FF C0 <len=17> <precision=8> <height:2> <width:2> <components=3> ...
  const sofPayload = Buffer.alloc(15);
  sofPayload[0] = 8;
  sofPayload.writeUInt16BE(height, 1);
  sofPayload.writeUInt16BE(width, 3);
  sofPayload[5] = 3;
  const sofHeader = Buffer.alloc(4);
  sofHeader[0] = 0xff;
  sofHeader[1] = 0xc0;
  sofHeader.writeUInt16BE(17, 2);

  const sos = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]);
  const eoi = Buffer.from([0xff, 0xd9]);
  return Buffer.concat([soi, sofHeader, sofPayload, sos, eoi]);
}

function createMinimalValidWebp(width = 640, height = 480, opts: { animated?: boolean } = {}): Buffer {
  // VP8X chunk (10 bytes data -> total 18 bytes) + RIFF header (12 bytes) = 30 bytes
  const vp8xData = Buffer.alloc(10);
  vp8xData[0] = opts.animated ? 0x02 : 0x00;
  const wMinus1 = width - 1;
  const hMinus1 = height - 1;
  vp8xData[4] = wMinus1 & 0xff;
  vp8xData[5] = (wMinus1 >> 8) & 0xff;
  vp8xData[6] = (wMinus1 >> 16) & 0xff;
  vp8xData[7] = hMinus1 & 0xff;
  vp8xData[8] = (hMinus1 >> 8) & 0xff;
  vp8xData[9] = (hMinus1 >> 16) & 0xff;

  const chunkHeader = Buffer.alloc(8);
  chunkHeader.write('VP8X', 0, 'ascii');
  chunkHeader.writeUInt32LE(10, 4);

  const riffPayloadSize = 4 + 8 + 10; // WEBP + VP8X
  const riff = Buffer.alloc(12);
  riff.write('RIFF', 0, 'ascii');
  riff.writeUInt32LE(riffPayloadSize, 4);
  riff.write('WEBP', 8, 'ascii');

  return Buffer.concat([riff, chunkHeader, vp8xData]);
}

function mockEmptyCmsReferences() {
  const emptyChain = { select: () => ({ lean: vi.fn().mockResolvedValue([]) }) } as any;
  vi.spyOn(Service, 'find').mockReturnValue(emptyChain);
  vi.spyOn(Industry, 'find').mockReturnValue(emptyChain);
  vi.spyOn(CaseStudy, 'find').mockReturnValue(emptyChain);
  vi.spyOn(Blog, 'find').mockReturnValue(emptyChain);
  vi.spyOn(Client, 'find').mockReturnValue(emptyChain);
  vi.spyOn(TeamMember, 'find').mockReturnValue(emptyChain);
  vi.spyOn(Award, 'find').mockReturnValue(emptyChain);
  vi.spyOn(MediaMention, 'find').mockReturnValue(emptyChain);
  vi.spyOn(News, 'find').mockReturnValue(emptyChain);
  vi.spyOn(Gallery, 'find').mockReturnValue(emptyChain);
  vi.spyOn(Settings, 'find').mockReturnValue(emptyChain);
}

describe('Phase 2F — Cloudinary Public Media Management & CMS Asset Security', () => {
  const prevMediaProvider = process.env.MEDIA_STORAGE_PROVIDER;
  const prevPermanentDelete = process.env.MEDIA_PERMANENT_DELETE_ENABLED;

  beforeEach(() => {
    vi.restoreAllMocks();
    __resetMemoryMediaStoreForTests();
    __setPublicMediaStorageProviderForTests(null);
    process.env.MEDIA_STORAGE_PROVIDER = 'memory-test';
    delete process.env.MEDIA_PERMANENT_DELETE_ENABLED;
  });

  afterEach(() => {
    __setPublicMediaStorageProviderForTests(null);
    if (prevMediaProvider !== undefined) {
      process.env.MEDIA_STORAGE_PROVIDER = prevMediaProvider;
    } else {
      delete process.env.MEDIA_STORAGE_PROVIDER;
    }
    if (prevPermanentDelete !== undefined) {
      process.env.MEDIA_PERMANENT_DELETE_ENABLED = prevPermanentDelete;
    } else {
      delete process.env.MEDIA_PERMANENT_DELETE_ENABLED;
    }
  });

  describe('Image Validation & Binary Decompression-Bomb Checks', () => {
    it('accepts valid static JPEG, PNG, and WebP buffers with sanitized filenames', () => {
      const png = validateUploadedPublicImage({
        originalname: '../../folder/hero..banner.png',
        mimetype: 'image/png',
        buffer: createMinimalValidPng(800, 600),
      });
      expect(png.format).toBe('png');
      expect(png.mimeType).toBe('image/png');
      expect(png.width).toBe(800);
      expect(png.height).toBe(600);
      expect(png.originalFilename).toBe('hero.banner.png');
      expect(png.checksumSha256).toHaveLength(64);

      const jpg = validateUploadedPublicImage({
        originalname: 'Press_Photo.jpeg',
        mimetype: 'image/jpeg',
        buffer: createMinimalValidJpeg(1200, 630),
      });
      expect(jpg.format).toBe('jpg');
      expect(jpg.width).toBe(1200);
      expect(jpg.height).toBe(630);

      const webp = validateUploadedPublicImage({
        originalname: 'card.webp',
        mimetype: 'image/webp',
        buffer: createMinimalValidWebp(640, 480),
      });
      expect(webp.format).toBe('webp');
      expect(webp.width).toBe(640);
      expect(webp.height).toBe(480);
    });

    it('rejects SVG, HTML polyglots, MIME spoofing, animated images, oversized buffers, and huge dimensions', () => {
      expect(() =>
        validateUploadedPublicImage({
          originalname: 'vector.svg',
          mimetype: 'image/svg+xml',
          buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
        })
      ).toThrow(/Unsupported image/);

      // HTML masquerading as PNG
      expect(() =>
        validateUploadedPublicImage({
          originalname: 'evil.png',
          mimetype: 'image/png',
          buffer: Buffer.from('<!doctype html><script>alert(1)</script>'),
        })
      ).toThrow(/strictly rejected/i);

      // JPEG bytes disguised as .png
      expect(() =>
        validateUploadedPublicImage({
          originalname: 'spoof.png',
          mimetype: 'image/png',
          buffer: createMinimalValidJpeg(500, 500),
        })
      ).toThrow(/do not match/i);

      // Animated APNG
      expect(() =>
        validateUploadedPublicImage({
          originalname: 'anim.png',
          mimetype: 'image/png',
          buffer: createMinimalValidPng(500, 500, { apng: true }),
        })
      ).toThrow(/Animated PNG/i);

      // Animated WebP
      expect(() =>
        validateUploadedPublicImage({
          originalname: 'anim.webp',
          mimetype: 'image/webp',
          buffer: createMinimalValidWebp(500, 500, { animated: true }),
        })
      ).toThrow(/Animated WebP/i);

      // Oversized dimensions (decompression bomb guard)
      expect(() =>
        validateUploadedPublicImage({
          originalname: 'bomb.png',
          mimetype: 'image/png',
          buffer: createMinimalValidPng(5000, 5000),
        })
      ).toThrow(/exceed safe public media limits/i);

      // Oversized file bytes
      expect(() =>
        validateUploadedPublicImage({
          originalname: 'huge.png',
          mimetype: 'image/png',
          buffer: Buffer.alloc(MAX_MEDIA_IMAGE_BYTES + 10),
        })
      ).toThrow(/exceeds the maximum allowed size/i);

      // Trailing ZIP/script garbage concatenated after PNG IEND
      const pollutedPng = Buffer.concat([
        createMinimalValidPng(400, 300),
        Buffer.from('PK\x03\x04evil_polyglot_payload_more_than_16_bytes'),
      ]);
      expect(() =>
        validateUploadedPublicImage({
          originalname: 'polyglot.png',
          mimetype: 'image/png',
          buffer: pollutedPng,
        })
      ).toThrow(/unexpected trailing payload/i);
    });

    it('restricts memory-test media storage provider strictly to NODE_ENV=test', () => {
      for (const nodeEnv of ['production', 'development'] as const) {
        const parsed = envSchema.safeParse({
          NODE_ENV: nodeEnv,
          MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/db',
          GOOGLE_CLIENT_ID: 'client-id',
          GOOGLE_CLIENT_SECRET: 'client-secret',
          SESSION_SECRET: 'a_very_long_production_session_secret_32chars',
          MEDIA_STORAGE_PROVIDER: 'memory-test',
        });
        expect(parsed.success).toBe(false);
      }
    });
  });

  describe('RBAC, CSRF & Disabled Provider Fail-Safe', () => {
    it('blocks unauthenticated, inactive user, and unauthorized roles cleanly', async () => {
      const unauth = await request(app).get('/api/admin/media-assets');
      expect(unauth.status).toBe(401);

      const hrSession = await createAuthenticatedSession({ role: 'HR_MANAGER' });
      const hrRes = await hrSession.agent.get('/api/admin/media-assets');
      expect(hrRes.status).toBe(403);

      const leadSession = await createAuthenticatedSession({ role: 'LEAD_MANAGER' });
      const leadUpload = await leadSession.agent
        .post('/api/admin/media-assets/upload')
        .attach('file', createMinimalValidPng(400, 300), 'lead.png');
      expect(leadUpload.status).toBe(403);

      const editorSession = await createAuthenticatedSession({ role: 'EDITOR', active: true });
      editorSession.setActive(false);
      const deactivatedRes = await editorSession.agent.get('/api/admin/media-assets');
      expect(deactivatedRes.status).toBe(403);
    });

    it('allows EDITOR upload while restricting EDITOR from managing shared metadata or deleting remote assets', async () => {
      const editorSession = await createAuthenticatedSession({ role: 'EDITOR' });

      let storedDoc: any = null;
      vi.spyOn(MediaAsset, 'findOne').mockReturnValue({
        lean: vi.fn().mockResolvedValue(null),
      } as any);
      vi.spyOn(MediaAsset, 'create').mockImplementation(async (doc: any) => {
        storedDoc = {
          _id: '65f1a2b3c4d5e6f7a8b9c201',
          ...doc,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        return storedDoc;
      });
      vi.spyOn(MediaAsset, 'findByIdAndUpdate').mockImplementation((_id: any, update: any) => {
        Object.assign(storedDoc, update.$set);
        return {
          lean: vi.fn().mockResolvedValue(storedDoc),
        } as any;
      });

      const uploadRes = await editorSession.agent
        .post('/api/admin/media-assets/upload')
        .set('Origin', 'http://localhost:3000')
        .field('title', 'Editorial Summit Banner')
        .field('category', 'insights')
        .field('altText', 'Editorial summit hall')
        .attach('file', createMinimalValidPng(800, 450), 'summit.png');

      expect(uploadRes.status).toBe(201);
      expect(uploadRes.body.success).toBe(true);
      expect(uploadRes.body.data.lifecycleStatus).toBe('active');
      expect(uploadRes.body.data.deliveryType).toBe('upload');
      expect(uploadRes.body.data.secureUrl).toMatch(/^https:\/\/res\.cloudinary\.com\//);

      // EDITOR cannot mutate shared global asset metadata (restricted to CONTENT_MANAGER / SUPER_ADMIN)
      const manageAttempt = await editorSession.agent
        .patch('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c201')
        .set('Origin', 'http://localhost:3000')
        .send({ title: 'Overwritten By Editor' });
      expect(manageAttempt.status).toBe(403);

      // EDITOR cannot delete remote media assets
      const deleteAttempt = await editorSession.agent
        .delete('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c201')
        .set('Origin', 'http://localhost:3000')
        .send({ confirmDelete: true });
      expect(deleteAttempt.status).toBe(403);

      // Unexpected multipart field name is rejected cleanly
      const badFieldUpload = await editorSession.agent
        .post('/api/admin/media-assets/upload')
        .set('Origin', 'http://localhost:3000')
        .attach('wrongField', createMinimalValidPng(400, 300), 'bad.png');
      expect(badFieldUpload.status).toBe(400);
      expect(badFieldUpload.body.error.code).toBe('INVALID_MULTIPART_REQUEST');
    });

    it('rejects missing or untrusted CSRF Origin on upload & delete requests', async () => {
      const adminSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      const csrfRes = await adminSession.agent
        .post('/api/admin/media-assets/upload')
        .set('Origin', 'https://evil-attacker.example.com')
        .attach('file', createMinimalValidPng(400, 300), 'csrf.png');
      expect(csrfRes.status).toBe(403);

      const missingOriginRes = await adminSession.agent
        .post('/api/admin/media-assets/upload')
        .attach('file', createMinimalValidPng(400, 300), 'missing-origin.png');
      expect(missingOriginRes.status).toBe(403);
    });

    it('fails upload explicitly with 503 when MEDIA_STORAGE_PROVIDER=disabled while keeping list/CMS functional', async () => {
      process.env.MEDIA_STORAGE_PROVIDER = 'disabled';
      const adminSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      const uploadRes = await adminSession.agent
        .post('/api/admin/media-assets/upload')
        .set('Origin', 'http://localhost:3000')
        .attach('file', createMinimalValidPng(400, 300), 'disabled.png');
      expect(uploadRes.status).toBe(503);
      expect(uploadRes.body.error.code).toBe('MEDIA_STORAGE_DISABLED');

      vi.spyOn(MediaAsset, 'find').mockReturnValue({
        sort: () => ({ skip: () => ({ limit: () => ({ lean: vi.fn().mockResolvedValue([]) }) }) }),
      } as any);
      vi.spyOn(MediaAsset, 'countDocuments').mockResolvedValue(0 as any);

      const listRes = await adminSession.agent.get('/api/admin/media-assets');
      expect(listRes.status).toBe(200);
      expect(listRes.body.meta.storage.provider).toBe('disabled');
      expect(listRes.body.meta.storage.configured).toBe(false);
    });
  });

  describe('Upload Lifecycle, Failure Recovery & CMS Reference Protection', () => {
    it('persists uploading intent before remote transfer and transitions to upload_failed on remote timeout without retry', async () => {
      const adminSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      const events: string[] = [];

      const intentRecord: any = { _id: '65f1a2b3c4d5e6f7a8b9c301', lifecycleStatus: 'uploading' };
      vi.spyOn(MediaAsset, 'findOne').mockReturnValue({
        lean: vi.fn().mockResolvedValue(null),
      } as any);
      vi.spyOn(MediaAsset, 'create').mockImplementation(async (doc: any) => {
        events.push(`db_create:${doc.lifecycleStatus}`);
        Object.assign(intentRecord, doc);
        return intentRecord;
      });
      vi.spyOn(MediaAsset, 'findByIdAndUpdate').mockImplementation(async (_id: any, update: any) => {
        events.push(`db_update:${update.$set.lifecycleStatus}`);
        Object.assign(intentRecord, update.$set);
        return intentRecord;
      });

      const failingProvider: PublicMediaStorageProvider = {
        providerName: 'cloudinary',
        uploadImage: vi.fn(async () => {
          events.push('remote_upload');
          throw new AppError('Timed out calling Cloudinary', 504, 'MEDIA_UPLOAD_TIMEOUT');
        }),
        deleteImage: vi.fn(),
      };
      __setPublicMediaStorageProviderForTests(failingProvider);

      const res = await adminSession.agent
        .post('/api/admin/media-assets/upload')
        .set('Origin', 'http://localhost:3000')
        .attach('file', createMinimalValidJpeg(1000, 800), 'timeout.jpg');

      expect(res.status).toBe(504);
      expect(failingProvider.uploadImage).toHaveBeenCalledTimes(1); // No automatic retry on ambiguous timeout
      expect(events).toEqual(['db_create:uploading', 'remote_upload', 'db_update:upload_failed']);
      expect(intentRecord.failureReason).toContain('Timed out calling Cloudinary');
    });

    it('reuses identical active SHA-256 asset without consuming duplicate Cloudinary upload credits', async () => {
      const editorSession = await createAuthenticatedSession({ role: 'EDITOR' });
      const existingActive = {
        _id: '65f1a2b3c4d5e6f7a8b9c355',
        title: 'Existing Brand Banner',
        publicId: 'kalka/media/brand/existing-banner',
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/brand/existing-banner.png',
        lifecycleStatus: 'active',
        storageProvider: 'cloudinary',
      };
      vi.spyOn(MediaAsset, 'findOne').mockReturnValue({
        lean: vi.fn().mockResolvedValue(existingActive),
      } as any);

      const remoteProvider: PublicMediaStorageProvider = {
        providerName: 'cloudinary',
        uploadImage: vi.fn(),
        deleteImage: vi.fn(),
      };
      __setPublicMediaStorageProviderForTests(remoteProvider);

      const res = await editorSession.agent
        .post('/api/admin/media-assets/upload')
        .set('Origin', 'http://localhost:3000')
        .attach('file', createMinimalValidPng(800, 600), 'duplicate-banner.png');

      expect(res.status).toBe(200);
      expect(res.body.meta.deduplicated).toBe(true);
      expect(res.body.data._id).toBe('65f1a2b3c4d5e6f7a8b9c355');
      expect(remoteProvider.uploadImage).not.toHaveBeenCalled();
    });

    it('ignores unrelated Cloudinary cloud URLs while blocking deletion on matching cloud CMS references', async () => {
      process.env.MEDIA_PERMANENT_DELETE_ENABLED = 'true';
      const adminSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      const assetDoc = {
        _id: '65f1a2b3c4d5e6f7a8b9c401',
        title: 'Crisis Banner',
        publicId: 'kalka/media/services/abc-crisis',
        secureUrl: 'https://res.cloudinary.com/kalka-prod/image/upload/v1/kalka/media/services/abc-crisis.webp',
        lifecycleStatus: 'active',
        deletionAttempts: 0,
        save: vi.fn(),
      };
      vi.spyOn(MediaAsset, 'findById').mockResolvedValue(assetDoc as any);
      vi.spyOn(MediaAsset, 'findOneAndUpdate').mockResolvedValue(assetDoc as any);
      const deleteSpy = vi.spyOn(MediaAsset, 'findByIdAndDelete').mockResolvedValue(null as any);

      mockEmptyCmsReferences();
      vi.spyOn(Service, 'find').mockReturnValue({
        select: () => ({
          lean: vi.fn().mockResolvedValue([
            {
              _id: '65f1a2b3c4d5e6f7a8b9d001',
              name: 'Unrelated Account Copy',
              status: 'published',
              heroImage: 'https://res.cloudinary.com/unrelated-cloud/image/upload/v1/kalka/media/services/abc-crisis.webp',
            },
            {
              _id: '65f1a2b3c4d5e6f7a8b9d002',
              name: 'Crisis Advisory Draft',
              status: 'draft',
              heroImage: 'https://res.cloudinary.com/kalka-prod/image/upload/f_auto,q_auto:good,c_limit,w_1600/kalka/media/services/abc-crisis.webp',
            },
          ]),
        }),
      } as any);

      const delRes = await adminSession.agent
        .delete('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c401')
        .set('Origin', 'http://localhost:3000')
        .send({ confirmDelete: true });

      expect(delRes.status).toBe(409);
      expect(delRes.body.error.code).toBe('ASSET_IN_USE');
      expect(delRes.body.error.references).toHaveLength(1);
      expect(delRes.body.error.references[0]).toMatchObject({
        module: 'services',
        title: 'Crisis Advisory Draft',
        status: 'draft',
      });
      expect(deleteSpy).not.toHaveBeenCalled();
    });

    it('rejects attaching a pending_deletion Cloudinary asset to CMS documents while preserving legacy local paths', async () => {
      const adminSession = await createAuthenticatedSession({ role: 'CONTENT_MANAGER' });

      vi.spyOn(Service, 'findOne').mockResolvedValue(null as any);
      vi.spyOn(MediaAsset, 'find').mockReturnValue({
        select: () => ({
          lean: vi.fn().mockResolvedValue([
            {
              publicId: 'kalka/media/services/old-deleting',
              lifecycleStatus: 'pending_deletion',
              secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/services/old-deleting.png',
            },
          ]),
        }),
      } as any);

      const blockedRes = await adminSession.agent
        .post('/api/admin/services')
        .set('Origin', 'http://localhost:3000')
        .send({
          name: 'Blocked Media Test',
          slug: 'blocked-media-test',
          shortDescription: 'Testing pending_deletion reference prevention.',
          description: 'Full description validating that pending deletion media cannot be attached.',
          heroImage: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/services/old-deleting.png',
          status: 'draft',
        });

      expect(blockedRes.status).toBe(409);
      expect(blockedRes.body.error.code).toBe('MEDIA_ASSET_NOT_SELECTABLE');

      // Active Cloudinary URL attaches cleanly (no unusable non-active hits) while acquiring and releasing reference-write lease
      const leaseSpy = vi.spyOn(MediaAsset, 'updateMany').mockResolvedValue({ acknowledged: true } as any);
      vi.spyOn(MediaAsset, 'find').mockReturnValue({
        select: () => ({
          lean: vi.fn().mockResolvedValue([]),
        }),
      } as any);
      vi.spyOn(Service, 'findOne').mockResolvedValue(null as any);
      vi.spyOn(Service, 'create').mockResolvedValue({
        _id: '65f1a2b3c4d5e6f7a8b9d098',
        name: 'Active Cloud Service',
        slug: 'active-cloud-service',
        heroImage: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/services/active-banner.webp',
        status: 'draft',
      } as any);

      const activeRes = await adminSession.agent
        .post('/api/admin/services')
        .set('Origin', 'http://localhost:3000')
        .send({
          name: 'Active Cloud Service',
          slug: 'active-cloud-service',
          shortDescription: 'Testing active reference-write lease acquisition and release.',
          description: 'Full description verifying reference-write lease around active Cloudinary media creation.',
          heroImage: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/services/active-banner.webp',
          status: 'draft',
        });

      expect(activeRes.status).toBe(201);
      expect(leaseSpy).toHaveBeenCalledTimes(2);
      expect((leaseSpy.mock.calls[0]?.[1] as any)?.$inc?.activeReferenceWrites).toBe(1);
      expect((leaseSpy.mock.calls[1]?.[1] as any)?.$inc?.activeReferenceWrites).toBe(-1);

      // Legacy static `/` paths bypass cleanly without blocking
      vi.spyOn(MediaAsset, 'find').mockReturnValue({
        select: () => ({ lean: vi.fn().mockResolvedValue([]) }),
      } as any);
      vi.spyOn(Service, 'findOne').mockResolvedValue(null as any);
      vi.spyOn(Service, 'create').mockResolvedValue({
        _id: '65f1a2b3c4d5e6f7a8b9d099',
        name: 'Legacy Local Path Service',
        slug: 'legacy-local-path-service',
        heroImage: '/assets/work/newsroom.webp',
        status: 'draft',
      } as any);

      const legacyRes = await adminSession.agent
        .post('/api/admin/services')
        .set('Origin', 'http://localhost:3000')
        .send({
          name: 'Legacy Local Path Service',
          slug: 'legacy-local-path-service',
          shortDescription: 'Testing backward compatible static asset paths.',
          description: 'Full description verifying legacy static paths remain completely supported.',
          heroImage: '/assets/work/newsroom.webp',
          status: 'draft',
        });

      expect(legacyRes.status).toBe(201);
    });

    it('transitions atomically through pending_deletion -> deletion_failed on remote destroy error and succeeds on retry-delete (including concurrent delete conflict guard)', async () => {
      process.env.MEDIA_PERMANENT_DELETE_ENABLED = 'true';
      const adminSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      mockEmptyCmsReferences();

      const transitions: string[] = [];
      const assetDoc: any = {
        _id: '65f1a2b3c4d5e6f7a8b9c501',
        title: 'Temporary Promo',
        publicId: 'kalka/media/general/temp-promo',
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/general/temp-promo.webp',
        lifecycleStatus: 'active',
        deletionAttempts: 0,
      };

      vi.spyOn(MediaAsset, 'findById').mockResolvedValue(assetDoc);
      vi.spyOn(MediaAsset, 'findOneAndUpdate').mockImplementation(async (_filter: any, update: any) => {
        Object.assign(assetDoc, update.$set);
        transitions.push(assetDoc.lifecycleStatus);
        return assetDoc;
      });
      vi.spyOn(MediaAsset, 'findByIdAndUpdate').mockImplementation(async (_id: any, update: any) => {
        Object.assign(assetDoc, update.$set);
        transitions.push(assetDoc.lifecycleStatus);
        return assetDoc;
      });
      const deleteDbSpy = vi.spyOn(MediaAsset, 'findByIdAndDelete').mockResolvedValue(assetDoc);

      const remoteFailProvider: PublicMediaStorageProvider = {
        providerName: 'cloudinary',
        uploadImage: vi.fn(),
        deleteImage: vi.fn(async () => {
          throw new AppError('Cloudinary API 502 error', 502, 'MEDIA_DELETE_FAILED');
        }),
      };
      __setPublicMediaStorageProviderForTests(remoteFailProvider);

      const firstDelete = await adminSession.agent
        .delete('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c501')
        .set('Origin', 'http://localhost:3000')
        .send({ confirmDelete: true });

      expect(firstDelete.status).toBe(502);
      expect(transitions).toEqual(['pending_deletion', 'deletion_failed']);
      expect(deleteDbSpy).not.toHaveBeenCalled();

      // Now retry when Cloudinary recovers
      const remoteOkProvider: PublicMediaStorageProvider = {
        providerName: 'cloudinary',
        uploadImage: vi.fn(),
        deleteImage: vi.fn(async () => ({ deleted: true, remoteResult: 'ok' })),
      };
      __setPublicMediaStorageProviderForTests(remoteOkProvider);

      const retryRes = await adminSession.agent
        .post('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c501/retry-delete')
        .set('Origin', 'http://localhost:3000')
        .send({});

      expect(retryRes.status).toBe(200);
      expect(retryRes.body.data.deleted).toBe(true);
      expect(retryRes.body.data.remoteDeleted).toBe(true);
      expect(deleteDbSpy).toHaveBeenCalledWith('65f1a2b3c4d5e6f7a8b9c501');

      // Concurrent deletion contention returns 409 ASSET_DELETE_CONFLICT
      vi.spyOn(MediaAsset, 'findOneAndUpdate').mockResolvedValue(null as any);
      const conflictDelete = await adminSession.agent
        .delete('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c501')
        .set('Origin', 'http://localhost:3000')
        .send({ confirmDelete: true });
      expect(conflictDelete.status).toBe(409);
      expect(conflictDelete.body.error.code).toBe('ASSET_DELETE_CONFLICT');
    });

    it('enforces MEDIA_PERMANENT_DELETE_ENABLED=false server-side safety lock across delete and retry-delete endpoints', async () => {
      delete process.env.MEDIA_PERMANENT_DELETE_ENABLED;
      const adminSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      const findSpy = vi.spyOn(MediaAsset, 'findById');
      const atomicSpy = vi.spyOn(MediaAsset, 'findOneAndUpdate');
      const remoteDeleteSpy = vi.fn();
      __setPublicMediaStorageProviderForTests({
        providerName: 'cloudinary',
        uploadImage: vi.fn(),
        deleteImage: remoteDeleteSpy,
      });

      const delRes = await adminSession.agent
        .delete('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c599')
        .set('Origin', 'http://localhost:3000')
        .send({ confirmDelete: true });
      expect(delRes.status).toBe(503);
      expect(delRes.body.error.code).toBe('MEDIA_PERMANENT_DELETE_DISABLED');

      const retryRes = await adminSession.agent
        .post('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c599/retry-delete')
        .set('Origin', 'http://localhost:3000')
        .send({});
      expect(retryRes.status).toBe(503);
      expect(retryRes.body.error.code).toBe('MEDIA_PERMANENT_DELETE_DISABLED');

      expect(findSpy).not.toHaveBeenCalled();
      expect(atomicSpy).not.toHaveBeenCalled();
      expect(remoteDeleteSpy).not.toHaveBeenCalled();

      // Defense-in-depth: resolved storage provider itself also blocks deleteImage when gate is false
      const { resolvePublicMediaStorageProvider } = await import(
        '../src/services/storage/publicMediaStorage.service'
      );
      __setPublicMediaStorageProviderForTests(null);
      process.env.MEDIA_STORAGE_PROVIDER = 'memory-test';
      const resolvedProvider = resolvePublicMediaStorageProvider();
      await expect(resolvedProvider.deleteImage('kalka/media/general/protected')).rejects.toMatchObject({
        statusCode: 503,
        errorCode: 'MEDIA_PERMANENT_DELETE_DISABLED',
      });
    });

    it('rolls lifecycleStatus back to active and aborts remote delete if a CMS reference appears after pending_deletion claim', async () => {
      process.env.MEDIA_PERMANENT_DELETE_ENABLED = 'true';
      const adminSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      mockEmptyCmsReferences();

      const assetDoc: any = {
        _id: '65f1a2b3c4d5e6f7a8b9c601',
        title: 'Race Protected Banner',
        publicId: 'kalka/media/services/race-banner',
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/services/race-banner.webp',
        lifecycleStatus: 'active',
        deletionAttempts: 0,
      };

      // Pre-claim check sees 0 Service references; post-claim recheck sees a concurrently committed Service reference
      vi.spyOn(Service, 'find')
        .mockReturnValueOnce({ select: () => ({ lean: vi.fn().mockResolvedValue([]) }) } as any)
        .mockReturnValueOnce({
          select: () => ({
            lean: vi.fn().mockResolvedValue([
              {
                _id: '65f1a2b3c4d5e6f7a8b9d601',
                name: 'Concurrent Service Commit',
                status: 'draft',
                heroImage: assetDoc.secureUrl,
              },
            ]),
          }),
        } as any);

      vi.spyOn(MediaAsset, 'findById').mockResolvedValue(assetDoc);
      vi.spyOn(MediaAsset, 'findOneAndUpdate').mockImplementation(async (_filter: any, update: any) => {
        Object.assign(assetDoc, update.$set);
        return assetDoc;
      });
      const rollbackSpy = vi.spyOn(MediaAsset, 'findByIdAndUpdate').mockImplementation(async (_id: any, update: any) => {
        Object.assign(assetDoc, update.$set);
        return assetDoc;
      });
      const remoteDeleteSpy = vi.fn();
      __setPublicMediaStorageProviderForTests({
        providerName: 'cloudinary',
        uploadImage: vi.fn(),
        deleteImage: remoteDeleteSpy,
      });

      const res = await adminSession.agent
        .delete('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c601')
        .set('Origin', 'http://localhost:3000')
        .send({ confirmDelete: true });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ASSET_IN_USE');
      expect(assetDoc.lifecycleStatus).toBe('active');
      expect(rollbackSpy).toHaveBeenCalledWith(
        '65f1a2b3c4d5e6f7a8b9c601',
        expect.objectContaining({
          $set: expect.objectContaining({ lifecycleStatus: 'active' }),
        })
      );
      expect(remoteDeleteSpy).not.toHaveBeenCalled();
    });

    it('recovers stale uploading intents non-destructively via /recover-upload while guarding active, fresh uploading, and EDITOR callers', async () => {
      const editorSession = await createAuthenticatedSession({ role: 'EDITOR' });
      const remoteDeleteSpy = vi.fn();
      __setPublicMediaStorageProviderForTests({
        providerName: 'cloudinary',
        uploadImage: vi.fn(),
        deleteImage: remoteDeleteSpy,
      });

      const forbiddenRes = await editorSession.agent
        .post('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c701/recover-upload')
        .set('Origin', 'http://localhost:3000')
        .send({});
      expect(forbiddenRes.status).toBe(403);

      // Establish manager session AFTER editor assertions because sessionTestHelper binds User.findById globally
      const managerSession = await createAuthenticatedSession({ role: 'CONTENT_MANAGER' });

      // Fresh uploading (< 2 min) cannot be prematurely marked failed
      vi.spyOn(MediaAsset, 'findById').mockResolvedValueOnce({
        _id: '65f1a2b3c4d5e6f7a8b9c702',
        lifecycleStatus: 'uploading',
        updatedAt: new Date(Date.now() - 20_000),
      } as any);
      const freshRes = await managerSession.agent
        .post('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c702/recover-upload')
        .set('Origin', 'http://localhost:3000')
        .send({});
      expect(freshRes.status).toBe(409);
      expect(freshRes.body.error.code).toBe('UPLOAD_STILL_IN_PROGRESS');

      // Active assets remain untouched
      vi.spyOn(MediaAsset, 'findById').mockResolvedValueOnce({
        _id: '65f1a2b3c4d5e6f7a8b9c703',
        lifecycleStatus: 'active',
        updatedAt: new Date(Date.now() - 600_000),
      } as any);
      const activeRes = await managerSession.agent
        .post('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c703/recover-upload')
        .set('Origin', 'http://localhost:3000')
        .send({});
      expect(activeRes.status).toBe(409);
      expect(activeRes.body.error.code).toBe('ASSET_ALREADY_ACTIVE');

      // Stale uploading (>= 2 min) transitions cleanly to upload_failed without remote Cloudinary delete
      const staleDoc: any = {
        _id: '65f1a2b3c4d5e6f7a8b9c704',
        title: 'Interrupted Banner Upload',
        publicId: 'kalka/media/general/interrupted-banner',
        secureUrl: '',
        lifecycleStatus: 'uploading',
        updatedAt: new Date(Date.now() - 5 * 60_000),
      };
      vi.spyOn(MediaAsset, 'findById').mockResolvedValueOnce(staleDoc);
      vi.spyOn(MediaAsset, 'findOneAndUpdate').mockResolvedValueOnce({
        ...staleDoc,
        lifecycleStatus: 'upload_failed',
        lastError: 'Stale uploading intent recovered manually before remote upload completed',
      } as any);

      const recoverRes = await managerSession.agent
        .post('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c704/recover-upload')
        .set('Origin', 'http://localhost:3000')
        .send({});
      expect(recoverRes.status).toBe(200);
      expect(recoverRes.body.data._id).toBe('65f1a2b3c4d5e6f7a8b9c704');
      expect(recoverRes.body.data.lifecycleStatus).toBe('upload_failed');
      expect(remoteDeleteSpy).not.toHaveBeenCalled();
    });

    it('recovers stale pending_deletion assets via retry-delete after crash interruption', async () => {
      process.env.MEDIA_PERMANENT_DELETE_ENABLED = 'true';
      const adminSession = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      mockEmptyCmsReferences();

      const stalePendingDoc: any = {
        _id: '65f1a2b3c4d5e6f7a8b9c750',
        title: 'Interrupted Delete Asset',
        publicId: 'kalka/media/general/interrupted-delete',
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/general/interrupted-delete.webp',
        lifecycleStatus: 'pending_deletion',
        deletionAttempts: 1,
        lastDeletionAttemptAt: new Date(Date.now() - 5 * 60_000),
      };

      vi.spyOn(MediaAsset, 'findById').mockResolvedValue(stalePendingDoc);
      vi.spyOn(MediaAsset, 'findOneAndUpdate').mockImplementation(async (filter: any, update: any) => {
        // Confirm retry-delete query explicitly includes stale pending_deletion branch
        expect(JSON.stringify(filter)).toContain('lastDeletionAttemptAt');
        Object.assign(stalePendingDoc, update.$set);
        return stalePendingDoc;
      });
      const deleteDbSpy = vi.spyOn(MediaAsset, 'findByIdAndDelete').mockResolvedValue(stalePendingDoc);
      __setPublicMediaStorageProviderForTests({
        providerName: 'cloudinary',
        uploadImage: vi.fn(),
        deleteImage: vi.fn(async () => ({ deleted: true, remoteResult: 'ok' })),
      });

      const res = await adminSession.agent
        .post('/api/admin/media-assets/65f1a2b3c4d5e6f7a8b9c750/retry-delete')
        .set('Origin', 'http://localhost:3000')
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.data.deleted).toBe(true);
      expect(res.body.data.remoteDeleted).toBe(true);
      expect(deleteDbSpy).toHaveBeenCalledWith('65f1a2b3c4d5e6f7a8b9c750');
    });

    it('rejects concurrent identical-SHA256 upload when another upload is actively in-flight (409 DUPLICATE_UPLOAD_IN_PROGRESS)', async () => {
      const adminSession = await createAuthenticatedSession({ role: 'CONTENT_MANAGER' });
      const uploadSpy = vi.fn();
      __setPublicMediaStorageProviderForTests({
        providerName: 'memory-test',
        uploadImage: uploadSpy,
        deleteImage: vi.fn(),
      });

      vi.spyOn(MediaAsset, 'findOne').mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: '65f1a2b3c4d5e6f7a8b9c801',
          publicId: 'kalka/media/general/in-flight',
          lifecycleStatus: 'uploading',
          updatedAt: new Date(),
        }),
      } as any);

      const res = await adminSession.agent
        .post('/api/admin/media-assets/upload')
        .set('Origin', 'http://localhost:3000')
        .field('category', 'general')
        .attach('file', createMinimalValidPng(400, 300), { filename: 'race-upload.png', contentType: 'image/png' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('DUPLICATE_UPLOAD_IN_PROGRESS');
      expect(uploadSpy).not.toHaveBeenCalled();
    });

    it('reuses identical asset without remote upload if a concurrent instance finalizes active between initial check and intent creation', async () => {
      const managerSession = await createAuthenticatedSession({ role: 'CONTENT_MANAGER' });
      const uploadSpy = vi.fn();
      __setPublicMediaStorageProviderForTests({
        providerName: 'cloudinary',
        uploadImage: uploadSpy,
        deleteImage: vi.fn(),
      });

      const activeRacedAsset = {
        _id: '65f1a2b3c4d5e6f7a8b9c850',
        title: 'Concurrently Finalized Banner',
        publicId: 'kalka/media/general/concurrent-active',
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/media/general/concurrent-active.png',
        lifecycleStatus: 'active',
        storageProvider: 'cloudinary',
      };

      // 1st lookup (pre-create) finds nothing; 2nd lookup (post-create) sees Request A's newly active record
      vi.spyOn(MediaAsset, 'findOne')
        .mockReturnValueOnce({ lean: vi.fn().mockResolvedValue(null) } as any)
        .mockReturnValueOnce({ lean: vi.fn().mockResolvedValue(activeRacedAsset) } as any);
      vi.spyOn(MediaAsset, 'create').mockResolvedValue({
        _id: '65f1a2b3c4d5e6f7a8b9c851',
        lifecycleStatus: 'uploading',
      } as any);
      const cleanupIntentSpy = vi.spyOn(MediaAsset, 'findByIdAndDelete').mockResolvedValue(null as any);

      const res = await managerSession.agent
        .post('/api/admin/media-assets/upload')
        .set('Origin', 'http://localhost:3000')
        .field('category', 'general')
        .attach('file', createMinimalValidPng(400, 300), { filename: 'race-transition.png', contentType: 'image/png' });

      expect(res.status).toBe(200);
      expect(res.body.meta?.deduplicated).toBe(true);
      expect(res.body.data._id).toBe('65f1a2b3c4d5e6f7a8b9c850');
      expect(cleanupIntentSpy).toHaveBeenCalledWith('65f1a2b3c4d5e6f7a8b9c851');
      expect(uploadSpy).not.toHaveBeenCalled();
    });
  });
});
