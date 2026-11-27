import { Service } from '../../models/Service';
import { Industry } from '../../models/Industry';
import { CaseStudy } from '../../models/CaseStudy';
import { Blog } from '../../models/Blog';
import { Client } from '../../models/Client';
import { TeamMember } from '../../models/TeamMember';
import { Award } from '../../models/Award';
import { MediaMention } from '../../models/MediaMention';
import { News } from '../../models/News';
import { Gallery } from '../../models/Gallery';
import { Settings } from '../../models/Settings';
import { IMediaAsset, MediaAsset } from '../../models/MediaAsset';

export interface MediaAssetReferenceItem {
  module: string;
  recordId: string;
  title: string;
  field: string;
  status: string;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface ParsedCloudinaryDeliveryRef {
  cloudName: string;
  publicId: string;
}

function parseCloudinaryDeliveryUrl(rawUrl: string): ParsedCloudinaryDeliveryRef | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') {
      return null;
    }
    const uploadMarker = '/image/upload/';
    const idx = parsed.pathname.indexOf(uploadMarker);
    if (idx === -1) return null;

    const cloudName = parsed.pathname.slice(0, idx).replace(/^\/+|\/+$/g, '');
    if (!cloudName || cloudName.includes('/')) {
      return null;
    }

    const rest = parsed.pathname.slice(idx + uploadMarker.length);
    if (!rest) return null;

    // Strip optional bounded transformation segments and optional version `vNNN/`
    const segments = rest.split('/').filter(Boolean);
    if (segments.length === 0) return null;

    const versionIdx = segments.findIndex((seg) => /^v\d+$/.test(seg));
    let idSegments: string[];
    if (versionIdx >= 0) {
      idSegments = segments.slice(versionIdx + 1);
    } else {
      let startIdx = 0;
      while (
        startIdx < segments.length - 1 &&
        /^[a-z]{1,3}_[^,/]+(?:,[a-z]{1,3}_[^,/]+)*$/i.test(segments[startIdx])
      ) {
        startIdx += 1;
      }
      idSegments = segments.slice(startIdx);
    }
    if (idSegments.length === 0) return null;

    const decodedSegments = idSegments.map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    });

    // Strip optional format extension on final segment
    const joined = decodedSegments.join('/').replace(/\.(jpg|jpeg|png|webp|avif)$/i, '');
    return joined ? { cloudName, publicId: joined } : null;
  } catch {
    return null;
  }
}

function getExpectedAssetCloudName(asset: Pick<IMediaAsset, 'secureUrl'>): string | null {
  if (asset.secureUrl) {
    const parsedAsset = parseCloudinaryDeliveryUrl(asset.secureUrl);
    if (parsedAsset) return parsedAsset.cloudName;
  }
  const envCloud = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  return envCloud || null;
}

function doesValueMatchAsset(value: unknown, asset: Pick<IMediaAsset, 'publicId' | 'secureUrl'>): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;

  if (asset.secureUrl && trimmed === asset.secureUrl) {
    return true;
  }

  // Compare without query/hash
  const baseValue = trimmed.split(/[?#]/)[0];
  const baseAssetUrl = asset.secureUrl ? asset.secureUrl.split(/[?#]/)[0] : '';
  if (baseAssetUrl && baseValue === baseAssetUrl) {
    return true;
  }

  if (asset.publicId && baseValue === asset.publicId) {
    return true;
  }

  const parsedRef = parseCloudinaryDeliveryUrl(trimmed);
  if (parsedRef && parsedRef.publicId === asset.publicId) {
    const expectedCloud = getExpectedAssetCloudName(asset);
    if (!expectedCloud || parsedRef.cloudName === expectedCloud) {
      return true;
    }
  }

  return false;
}

function buildAssetCandidateRegex(asset: Pick<IMediaAsset, 'publicId' | 'secureUrl'>): RegExp {
  const candidates: string[] = [];
  if (asset.publicId) {
    candidates.push(escapeRegExp(asset.publicId));
  }
  if (asset.secureUrl) {
    candidates.push(escapeRegExp(asset.secureUrl.split(/[?#]/)[0]));
  }
  return new RegExp(candidates.join('|'));
}

/**
 * Scans all CMS collections (published, draft, archived, and settings) for references
 * to a given MediaAsset before deletion is permitted.
 */
export async function findMediaAssetReferences(
  asset: Pick<IMediaAsset, 'publicId' | 'secureUrl'>
): Promise<MediaAssetReferenceItem[]> {
  if (!asset.publicId && !asset.secureUrl) {
    return [];
  }

  const regex = buildAssetCandidateRegex(asset);
  const refs: MediaAssetReferenceItem[] = [];

  const [
    services,
    industries,
    caseStudies,
    blogs,
    clients,
    teamMembers,
    awards,
    mediaMentions,
    newsItems,
    galleryItems,
    settingsDocs,
  ] = await Promise.all([
    Service.find({ heroImage: regex }).select('_id name status heroImage').lean(),
    Industry.find({ heroImage: regex }).select('_id name status heroImage').lean(),
    CaseStudy.find({ $or: [{ coverImage: regex }, { gallery: regex }] })
      .select('_id title status coverImage gallery')
      .lean(),
    Blog.find({ $or: [{ coverImage: regex }, { 'author.avatar': regex }] })
      .select('_id title status coverImage author.avatar')
      .lean(),
    Client.find({ $or: [{ logo: regex }, { logoAsset: regex }] })
      .select('_id name status logo logoAsset')
      .lean(),
    TeamMember.find({ photo: regex }).select('_id name status photo').lean(),
    Award.find({ image: regex }).select('_id name status image').lean(),
    MediaMention.find({ coverImage: regex }).select('_id title status coverImage').lean(),
    News.find({ coverImage: regex }).select('_id title status coverImage').lean(),
    Gallery.find({ imageUrl: regex }).select('_id title status imageUrl').lean(),
    Settings.find({ 'seoDefaults.ogImage': regex }).select('_id seoDefaults.ogImage').lean(),
  ]);

  for (const s of services) {
    if (doesValueMatchAsset(s.heroImage, asset)) {
      refs.push({
        module: 'services',
        recordId: String(s._id),
        title: s.name || 'Service',
        field: 'heroImage',
        status: s.status || 'unknown',
      });
    }
  }

  for (const ind of industries) {
    if (doesValueMatchAsset(ind.heroImage, asset)) {
      refs.push({
        module: 'industries',
        recordId: String(ind._id),
        title: ind.name || 'Industry',
        field: 'heroImage',
        status: ind.status || 'unknown',
      });
    }
  }

  for (const cs of caseStudies) {
    if (doesValueMatchAsset(cs.coverImage, asset)) {
      refs.push({
        module: 'case-studies',
        recordId: String(cs._id),
        title: cs.title || 'Case Study',
        field: 'coverImage',
        status: cs.status || 'unknown',
      });
    }
    if (Array.isArray(cs.gallery) && cs.gallery.some((g) => doesValueMatchAsset(g, asset))) {
      refs.push({
        module: 'case-studies',
        recordId: String(cs._id),
        title: cs.title || 'Case Study',
        field: 'gallery',
        status: cs.status || 'unknown',
      });
    }
  }

  for (const blog of blogs) {
    if (doesValueMatchAsset(blog.coverImage, asset)) {
      refs.push({
        module: 'blogs',
        recordId: String(blog._id),
        title: blog.title || 'Insight',
        field: 'coverImage',
        status: blog.status || 'unknown',
      });
    }
    if (doesValueMatchAsset(blog.author?.avatar, asset)) {
      refs.push({
        module: 'blogs',
        recordId: String(blog._id),
        title: blog.title || 'Insight',
        field: 'author.avatar',
        status: blog.status || 'unknown',
      });
    }
  }

  for (const client of clients) {
    if (doesValueMatchAsset(client.logo, asset)) {
      refs.push({
        module: 'clients',
        recordId: String(client._id),
        title: client.name || 'Client',
        field: 'logo',
        status: client.status || 'unknown',
      });
    }
    if (doesValueMatchAsset(client.logoAsset, asset)) {
      refs.push({
        module: 'clients',
        recordId: String(client._id),
        title: client.name || 'Client',
        field: 'logoAsset',
        status: client.status || 'unknown',
      });
    }
  }

  for (const member of teamMembers) {
    if (doesValueMatchAsset(member.photo, asset)) {
      refs.push({
        module: 'team',
        recordId: String(member._id),
        title: member.name || 'Team Member',
        field: 'photo',
        status: member.status || 'unknown',
      });
    }
  }

  for (const award of awards) {
    if (doesValueMatchAsset(award.image, asset)) {
      refs.push({
        module: 'awards',
        recordId: String(award._id),
        title: award.name || 'Award',
        field: 'image',
        status: award.status || 'unknown',
      });
    }
  }

  for (const mention of mediaMentions) {
    if (doesValueMatchAsset(mention.coverImage, asset)) {
      refs.push({
        module: 'media-mentions',
        recordId: String(mention._id),
        title: mention.title || 'Media Mention',
        field: 'coverImage',
        status: mention.status || 'unknown',
      });
    }
  }

  for (const news of newsItems) {
    if (doesValueMatchAsset(news.coverImage, asset)) {
      refs.push({
        module: 'news',
        recordId: String(news._id),
        title: news.title || 'News',
        field: 'coverImage',
        status: news.status || 'unknown',
      });
    }
  }

  for (const gal of galleryItems) {
    if (doesValueMatchAsset(gal.imageUrl, asset)) {
      refs.push({
        module: 'gallery',
        recordId: String(gal._id),
        title: gal.title || 'Gallery Item',
        field: 'imageUrl',
        status: gal.status || 'unknown',
      });
    }
  }

  for (const cfg of settingsDocs) {
    if (doesValueMatchAsset(cfg.seoDefaults?.ogImage, asset)) {
      refs.push({
        module: 'settings',
        recordId: String(cfg._id),
        title: 'Site Settings',
        field: 'seoDefaults.ogImage',
        status: 'active',
      });
    }
  }

  return refs;
}

import { AppError } from '../../utils/appError';

function extractTrackedLookupConditions(
  candidateUrls: Array<string | undefined | null>
): Array<Record<string, unknown>> {
  const cleaned = candidateUrls
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter(Boolean);
  if (cleaned.length === 0) return [];

  const publicIds = new Set<string>();
  const rawUrls = new Set<string>();
  const activeCloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const isMemoryTestMode =
    process.env.MEDIA_STORAGE_PROVIDER === 'memory-test' && process.env.NODE_ENV === 'test';

  for (const u of cleaned) {
    const extracted = parseCloudinaryDeliveryUrl(u);
    if (extracted) {
      rawUrls.add(u);
      if (
        !activeCloudName ||
        extracted.cloudName === activeCloudName ||
        (isMemoryTestMode && extracted.cloudName === 'kalka-test')
      ) {
        publicIds.add(extracted.publicId);
      }
    } else if (u.startsWith('kalka/media/')) {
      publicIds.add(u);
    } else if (u.startsWith('https://res.cloudinary.com/')) {
      rawUrls.add(u);
    }
  }

  const orConditions: Array<Record<string, unknown>> = [];
  if (rawUrls.size > 0) {
    orConditions.push({ secureUrl: { $in: Array.from(rawUrls) } });
  }
  if (publicIds.size > 0) {
    orConditions.push({ publicId: { $in: Array.from(publicIds) } });
  }
  return orConditions;
}

/**
 * Checks if any CMS payload URLs target a tracked MediaAsset that is pending deletion,
 * failed deletion, or not yet active. Non-tracked local `/` paths and external URLs pass through.
 */
export async function findUnusableTrackedMediaReferences(
  candidateUrls: Array<string | undefined | null>
): Promise<{ publicId: string; lifecycleStatus: string; url: string }[]> {
  const orConditions = extractTrackedLookupConditions(candidateUrls);
  if (orConditions.length === 0) return [];

  const tracked = await MediaAsset.find({
    $or: orConditions,
    lifecycleStatus: { $ne: 'active' },
  })
    .select('publicId lifecycleStatus secureUrl')
    .lean();

  return tracked.map((doc) => ({
    publicId: doc.publicId,
    lifecycleStatus: doc.lifecycleStatus,
    url: doc.secureUrl || doc.publicId,
  }));
}

/**
 * Prevents attaching media assets in uploading, failed, or pending_deletion states
 * to new or updated CMS content records.
 */
export async function assertSelectableMediaUrls(
  candidateUrls: Array<string | undefined | null>
): Promise<void> {
  const unusable = await findUnusableTrackedMediaReferences(candidateUrls);
  if (unusable.length > 0) {
    const first = unusable[0];
    throw new AppError(
      `Referenced media asset '${first.publicId}' is in '${first.lifecycleStatus}' state and cannot be attached to CMS content.`,
      409,
      'MEDIA_ASSET_NOT_SELECTABLE',
      true,
      unusable
    );
  }
}

const REFERENCE_LEASE_TTL_MS = 30 * 1000;

/**
 * Coordinates CMS reference writes with concurrent MediaAsset deletion by acquiring
 * an active-write lease on referenced active assets around the database write.
 * Note: This coordinates operations inside MongoDB cleanly; it is not a distributed cross-vendor lock with Cloudinary.
 */
export async function withMediaReferenceLease<T>(
  candidateUrls: Array<string | undefined | null>,
  operation: () => Promise<T>
): Promise<T> {
  const orConditions = extractTrackedLookupConditions(candidateUrls);
  if (orConditions.length === 0) {
    return operation();
  }

  await assertSelectableMediaUrls(candidateUrls);

  let leaseAcquired = false;
  if (typeof MediaAsset.updateMany === 'function') {
    const leaseExpiry = new Date(Date.now() + REFERENCE_LEASE_TTL_MS);
    await MediaAsset.updateMany(
      {
        $or: orConditions,
        lifecycleStatus: 'active',
      },
      {
        $inc: { activeReferenceWrites: 1 },
        $set: { referenceWriteLeaseExpiresAt: leaseExpiry },
      }
    );
    leaseAcquired = true;
  }

  try {
    // Re-verify no deletion transition occurred immediately prior to lease acquisition
    await assertSelectableMediaUrls(candidateUrls);
    return await operation();
  } finally {
    if (leaseAcquired && typeof MediaAsset.updateMany === 'function') {
      await MediaAsset.updateMany(
        {
          $or: orConditions,
          activeReferenceWrites: { $gt: 0 },
        },
        {
          $inc: { activeReferenceWrites: -1 },
        }
      ).catch(() => undefined);
    }
  }
}
