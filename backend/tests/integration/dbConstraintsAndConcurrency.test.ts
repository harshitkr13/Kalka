import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Settings } from '../../src/models/Settings';
import { Office } from '../../src/models/Office';
import { Career } from '../../src/models/Career';
import { CareerApplication } from '../../src/models/CareerApplication';
import { MediaAsset } from '../../src/models/MediaAsset';
import { Lead } from '../../src/models/Lead';
import {
  assertSafeConnectedTestDb,
  resolveSafeLocalTestTarget,
  type SafeLocalTestTarget,
} from '../helpers/integrationDbGuard';

let testTarget: SafeLocalTestTarget;

describe('Real MongoDB Indexes, Singleton Guarantees & Concurrency Integration Suite', () => {
  beforeAll(async () => {
    testTarget = resolveSafeLocalTestTarget();
    await mongoose.connect(testTarget.uri, { serverSelectionTimeoutMS: 5000 });
    assertSafeConnectedTestDb(mongoose.connection, testTarget);
    await Promise.all([
      Settings.syncIndexes(),
      Office.syncIndexes(),
      Career.syncIndexes(),
      CareerApplication.syncIndexes(),
      MediaAsset.syncIndexes(),
      Lead.syncIndexes(),
    ]);
  });

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      assertSafeConnectedTestDb(mongoose.connection, testTarget);
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      Settings.deleteMany({}),
      Office.deleteMany({}),
      Career.deleteMany({}),
      CareerApplication.deleteMany({}),
      MediaAsset.deleteMany({}),
      Lead.deleteMany({}),
    ]);
  });

  it('enforces the Settings singleton partial unique index, optimistic updatedAt locking, and preserves unrelated fields', async () => {
    const first = await Settings.create({
      siteName: 'Kalka Initial',
      contactEmail: 'desk@kalka.co',
      socialLinks: { linkedin: 'https://linkedin.com/company/kalka-co' },
    });
    await expect(Settings.create({ siteName: 'Kalka Duplicate' })).rejects.toMatchObject({
      code: 11000,
    });

    const staleTimestamp = first.updatedAt;
    const winner = await Settings.findOneAndUpdate(
      { _id: first._id, updatedAt: staleTimestamp },
      { $set: { siteName: 'Kalka Updated Once' } },
      { new: true }
    );
    expect(winner?.siteName).toBe('Kalka Updated Once');
    expect(winner?.contactEmail).toBe('desk@kalka.co');
    expect(winner?.socialLinks?.linkedin).toBe('https://linkedin.com/company/kalka-co');

    const staleRetry = await Settings.findOneAndUpdate(
      { _id: first._id, updatedAt: staleTimestamp },
      { $set: { siteName: 'Stale Overwrite Attempt' } },
      { new: true }
    );
    expect(staleRetry).toBeNull();
  });

  it('enforces single Headquarters uniqueness while allowing multiple non-HQ offices and sequential HQ swap', async () => {
    const originalHq = await Office.create({
      name: 'Faridabad HQ',
      city: 'Faridabad',
      country: 'India',
      address: 'Sector 28, Faridabad',
      isHeadquarters: true,
      status: 'published',
    });

    await Office.create({
      name: 'Delhi Bureau',
      city: 'New Delhi',
      country: 'India',
      address: 'Connaught Place, New Delhi',
      isHeadquarters: false,
      status: 'published',
    });
    const backupBureau = await Office.create({
      name: 'Mumbai Bureau',
      city: 'Mumbai',
      country: 'India',
      address: 'BKC, Mumbai',
      isHeadquarters: false,
      status: 'draft',
    });

    await expect(
      Office.create({
        name: 'Conflicting HQ',
        city: 'Gurugram',
        country: 'India',
        address: 'CyberHub, Gurugram',
        isHeadquarters: true,
        status: 'published',
      })
    ).rejects.toMatchObject({ code: 11000 });

    // Demoting prior HQ then promoting replacement succeeds cleanly without duplicate-key conflict
    await Office.findByIdAndUpdate(originalHq._id, { $set: { isHeadquarters: false } });
    const promoted = await Office.findByIdAndUpdate(
      backupBureau._id,
      { $set: { isHeadquarters: true, status: 'published' } },
      { new: true }
    );
    expect(promoted?.isHeadquarters).toBe(true);
  });

  it('enforces CareerApplication uniqueness per (careerId, email) and applicationRef, compound indexes, and atomic status transition', async () => {
    const career = await Career.create({
      title: 'Senior PR Strategist',
      slug: 'senior-pr-strategist',
      department: 'Advisory',
      location: 'New Delhi',
      employmentType: 'full-time',
      summary: 'Lead strategic media campaigns.',
      description: 'Detailed strategic advisory role.',
      status: 'open',
    });

    const appDoc = await CareerApplication.create({
      applicationRef: 'KCO-2026-0001',
      careerId: career._id,
      jobTitleSnapshot: career.title,
      jobSlugSnapshot: career.slug,
      fullName: 'Asha Mehta',
      email: 'asha@example.com',
      phone: '+919811111111',
      privacyAcknowledged: true,
      privacyAcknowledgedAt: new Date(),
      resume: {
        provider: 'memory-test',
        objectKey: 'resumes/asha.pdf',
        originalFilename: 'asha.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 2048,
        sha256: 'a'.repeat(64),
      },
    });

    // Duplicate email for same careerId fails unique index
    await expect(
      CareerApplication.create({
        applicationRef: 'KCO-2026-0002',
        careerId: career._id,
        jobTitleSnapshot: career.title,
        jobSlugSnapshot: career.slug,
        fullName: 'Asha Duplicate',
        email: 'ASHA@example.com',
        phone: '+919811111111',
        privacyAcknowledged: true,
        privacyAcknowledgedAt: new Date(),
        resume: {
          provider: 'memory-test',
          objectKey: 'resumes/asha2.pdf',
          originalFilename: 'asha2.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 2048,
          sha256: 'b'.repeat(64),
        },
      })
    ).rejects.toMatchObject({ code: 11000 });

    // Duplicate applicationRef fails unique index
    const otherCareer = await Career.create({
      title: 'Crisis Analyst',
      slug: 'crisis-analyst',
      department: 'Advisory',
      location: 'New Delhi',
      employmentType: 'full-time',
      summary: 'Monitor and brief rapid-response media desks.',
      description: 'Detailed crisis analyst role.',
      status: 'open',
    });
    await expect(
      CareerApplication.create({
        applicationRef: 'KCO-2026-0001',
        careerId: otherCareer._id,
        jobTitleSnapshot: otherCareer.title,
        jobSlugSnapshot: otherCareer.slug,
        fullName: 'Ria Sen',
        email: 'ria@example.com',
        phone: '+919811111112',
        privacyAcknowledged: true,
        privacyAcknowledgedAt: new Date(),
        resume: {
          provider: 'memory-test',
          objectKey: 'resumes/ria.pdf',
          originalFilename: 'ria.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 2048,
          sha256: 'd'.repeat(64),
        },
      })
    ).rejects.toMatchObject({ code: 11000 });

    const indexes = await CareerApplication.collection.indexes();
    const indexKeys = indexes.map((idx) => JSON.stringify(idx.key));
    expect(indexKeys).toContain(JSON.stringify({ status: 1, archived: 1, createdAt: -1 }));
    expect(indexKeys).toContain(JSON.stringify({ careerId: 1, status: 1, createdAt: -1 }));

    const won = await CareerApplication.findOneAndUpdate(
      { _id: appDoc._id, status: 'RECEIVED' },
      { $set: { status: 'UNDER_REVIEW' } },
      { new: true }
    );
    expect(won?.status).toBe('UNDER_REVIEW');

    const lostRace = await CareerApplication.findOneAndUpdate(
      { _id: appDoc._id, status: 'RECEIVED' },
      { $set: { status: 'SHORTLISTED' } },
      { new: true }
    );
    expect(lostRace).toBeNull();
  });

  it('enforces MediaAsset uploading checksum and cloudinaryAssetId uniqueness and reference-lease release', async () => {
    const checksum = 'c'.repeat(64);
    const uploading = await MediaAsset.create({
      title: 'Campaign Cover',
      category: 'news',
      storageProvider: 'cloudinary',
      publicId: 'kalka/news/cover-1',
      folder: 'kalka/news',
      originalFilename: 'cover-1.png',
      mimeType: 'image/png',
      format: 'png',
      bytes: 4096,
      width: 1200,
      height: 630,
      checksumSha256: checksum,
      lifecycleStatus: 'uploading',
    });

    await expect(
      MediaAsset.create({
        title: 'Concurrent Duplicate',
        category: 'news',
        storageProvider: 'cloudinary',
        publicId: 'kalka/news/cover-2',
        folder: 'kalka/news',
        originalFilename: 'cover-2.png',
        mimeType: 'image/png',
        format: 'png',
        bytes: 4096,
        width: 1200,
        height: 630,
        checksumSha256: checksum,
        lifecycleStatus: 'uploading',
      })
    ).rejects.toMatchObject({ code: 11000 });

    const activated = await MediaAsset.findByIdAndUpdate(
      uploading._id,
      {
        $set: {
          lifecycleStatus: 'active',
          cloudinaryAssetId: 'cid-12345',
          secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/news/cover-1.png',
          activeReferenceWrites: 1,
          referenceWriteLeaseExpiresAt: new Date(Date.now() + 60_000),
        },
      },
      { new: true }
    );
    expect(activated?.lifecycleStatus).toBe('active');
    expect(activated?.activeReferenceWrites).toBe(1);

    // Duplicate non-null cloudinaryAssetId must fail unique partial index
    await expect(
      MediaAsset.create({
        title: 'Colliding Cloudinary ID',
        category: 'news',
        storageProvider: 'cloudinary',
        cloudinaryAssetId: 'cid-12345',
        publicId: 'kalka/news/cover-3',
        folder: 'kalka/news',
        originalFilename: 'cover-3.png',
        mimeType: 'image/png',
        format: 'png',
        bytes: 4096,
        width: 1200,
        height: 630,
        checksumSha256: 'e'.repeat(64),
        lifecycleStatus: 'active',
      })
    ).rejects.toMatchObject({ code: 11000 });

    const released = await MediaAsset.findOneAndUpdate(
      { _id: uploading._id, activeReferenceWrites: { $gt: 0 } },
      { $inc: { activeReferenceWrites: -1 }, $unset: { referenceWriteLeaseExpiresAt: 1 } },
      { new: true }
    );
    expect(released?.activeReferenceWrites).toBe(0);
  });

  it('persists Lead archive/restore state transitions and blocks conditional mutations on archived records', async () => {
    const actorId = new Types.ObjectId();
    const lead = await Lead.create({
      fullName: 'Rohan Kapoor',
      email: 'rohan@enterprise.in',
      phone: '+919822222222',
      company: 'Enterprise India',
      message: 'Need crisis preparedness workshop.',
      consent: true,
    });
    expect(lead.isArchived).toBe(false);

    const archived = await Lead.findOneAndUpdate(
      { _id: lead._id, isArchived: false },
      { $set: { isArchived: true, archivedAt: new Date(), archivedBy: actorId } },
      { new: true }
    );
    expect(archived?.isArchived).toBe(true);

    // Conditional non-archived mutation or delete while archived must return null
    const blockedMutation = await Lead.findOneAndUpdate(
      { _id: lead._id, isArchived: { $ne: true } },
      { $set: { status: 'QUALIFIED' } },
      { new: true }
    );
    expect(blockedMutation).toBeNull();

    const blockedDelete = await Lead.findOneAndDelete({
      _id: lead._id,
      isArchived: { $ne: true },
    });
    expect(blockedDelete).toBeNull();
    expect(await Lead.exists({ _id: lead._id })).not.toBeNull();

    const restored = await Lead.findOneAndUpdate(
      { _id: lead._id, isArchived: true },
      { $set: { isArchived: false }, $unset: { archivedAt: 1, archivedBy: 1 } },
      { new: true }
    );
    expect(restored?.isArchived).toBe(false);
    expect(restored?.archivedAt).toBeUndefined();
  });
});
