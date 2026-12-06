import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { News } from '../../models/News';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { hasPermission } from '../auth/permissions';
import { buildSafeSearchRegex, resolveAllowedSortField } from '../../utils/querySafety';
import { withMediaReferenceLease } from '../../services/media/mediaUsage.service';
import { paginationQuerySchema, createNewsSchema, updateNewsSchema } from './admin.validation';

const ALLOWED_NEWS_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'publishedAt',
  'title',
  'slug',
  'category',
  'status',
  'featured',
] as const;

export async function listNews(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const query = paginationQuerySchema.parse(req.query);
    const filter: Record<string, unknown> = {};

    if (query.status && query.status !== 'all') {
      filter.status = query.status;
    }

    if (query.category) {
      filter.category = query.category;
    }

    const searchRegex = buildSafeSearchRegex(query.search, 'search');
    if (searchRegex) {
      filter.$or = [
        { title: searchRegex },
        { slug: searchRegex },
        { summary: searchRegex },
        { category: searchRegex },
        { source: searchRegex },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const sortField = resolveAllowedSortField(query.sort, ALLOWED_NEWS_SORT_FIELDS, 'publishedAt');
    const sortOrder = query.order === 'asc' ? 1 : -1;

    const [newsItems, total] = await Promise.all([
      News.find(filter)
        .sort({ [sortField]: sortOrder, createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean(),
      News.countDocuments(filter),
    ]);

    sendSuccess(res, newsItems, 'News items retrieved successfully', 200, {
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    });
  } catch (error) {
    next(error);
  }
}

export async function getNewsById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid news item ID format', 400, 'INVALID_IDENTIFIER');
    }

    const item = await News.findById(id).lean();
    if (!item) {
      throw AppError.notFound(`News item not found with ID '${id}'`);
    }

    sendSuccess(res, item, 'News item retrieved successfully');
  } catch (error) {
    next(error);
  }
}

export async function createNews(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = createNewsSchema.parse(req.body);

    if (body.status === 'published' && req.user) {
      if (!hasPermission(req.user.role, 'news:publish')) {
        throw AppError.forbidden('Publishing news requires news:publish permission. Save as draft instead.');
      }
    }

    const normalizedSlug = body.slug.toLowerCase();
    const existing = await News.findOne({ slug: normalizedSlug });
    if (existing) {
      throw new AppError(`A news item with slug '${body.slug}' already exists`, 409, 'DUPLICATE_SLUG');
    }

    const newItem = await withMediaReferenceLease([body.coverImage], () =>
      News.create({
        title: body.title,
        slug: normalizedSlug,
        summary: body.summary,
        content: body.content,
        category: body.category,
        source: body.source || undefined,
        externalUrl: body.externalUrl || undefined,
        coverImage: body.coverImage || undefined,
        featured: body.featured,
        status: body.status,
        publishedAt: body.publishedAt ? new Date(body.publishedAt) : new Date(),
      })
    );

    sendSuccess(res, newItem, 'News item created successfully', 201);
  } catch (error) {
    next(error);
  }
}

export async function updateNews(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid news item ID format', 400, 'INVALID_IDENTIFIER');
    }

    const body = updateNewsSchema.parse(req.body);
    const newsItem = await News.findById(id);
    if (!newsItem) {
      throw AppError.notFound(`News item not found with ID '${id}'`);
    }

    const canPublish = req.user ? hasPermission(req.user.role, 'news:publish') : false;

    if (
      !canPublish &&
      (newsItem.status !== 'draft' || (body.status !== undefined && body.status !== 'draft'))
    ) {
      throw AppError.forbidden(
        'Publishing, unpublishing, archiving, or editing non-draft news requires news:publish permission.'
      );
    }

    if (body.slug && body.slug.toLowerCase() !== newsItem.slug) {
      const slugExists = await News.findOne({
        slug: body.slug.toLowerCase(),
        _id: { $ne: id },
      });
      if (slugExists) {
        throw new AppError(`A news item with slug '${body.slug}' already exists`, 409, 'DUPLICATE_SLUG');
      }
      newsItem.slug = body.slug.toLowerCase();
    }

    const mediaRefs = [body.coverImage !== undefined ? body.coverImage : newsItem.coverImage];
    const savedNewsItem = await withMediaReferenceLease(mediaRefs, async () => {
      if (!canPublish) {
        const setFields: Record<string, unknown> = {};
        const unsetFields: Record<string, unknown> = {};

        if (body.title !== undefined) setFields.title = body.title;
        if (body.slug !== undefined) setFields.slug = body.slug.toLowerCase();
        if (body.summary !== undefined) setFields.summary = body.summary;
        if (body.content !== undefined) setFields.content = body.content;
        if (body.category !== undefined) setFields.category = body.category;
        if (body.featured !== undefined) setFields.featured = body.featured;
        if (body.publishedAt !== undefined && body.publishedAt !== '') {
          setFields.publishedAt = new Date(body.publishedAt);
        }

        if (body.source !== undefined) {
          if (body.source) setFields.source = body.source;
          else unsetFields.source = 1;
        }
        if (body.externalUrl !== undefined) {
          if (body.externalUrl) setFields.externalUrl = body.externalUrl;
          else unsetFields.externalUrl = 1;
        }
        if (body.coverImage !== undefined) {
          if (body.coverImage) setFields.coverImage = body.coverImage;
          else unsetFields.coverImage = 1;
        }

        const updateOp: Record<string, unknown> = {};
        if (Object.keys(setFields).length > 0) updateOp.$set = setFields;
        if (Object.keys(unsetFields).length > 0) updateOp.$unset = unsetFields;

        const atomicUpdated =
          Object.keys(updateOp).length > 0
            ? await News.findOneAndUpdate(
                { _id: id, status: 'draft' },
                updateOp,
                { new: true, runValidators: true }
              )
            : await News.findOne({ _id: id, status: 'draft' });

        if (!atomicUpdated) {
          throw new AppError(
            'News item publication status changed concurrently; draft-only edit rejected.',
            409,
            'NEWS_STATE_CONFLICT'
          );
        }
        return atomicUpdated;
      }

      if (body.title !== undefined) newsItem.title = body.title;
      if (body.summary !== undefined) newsItem.summary = body.summary;
      if (body.content !== undefined) newsItem.content = body.content;
      if (body.category !== undefined) newsItem.category = body.category;
      if (body.source !== undefined) newsItem.source = body.source || undefined;
      if (body.externalUrl !== undefined) newsItem.externalUrl = body.externalUrl || undefined;
      if (body.coverImage !== undefined) newsItem.coverImage = body.coverImage || undefined;
      if (body.featured !== undefined) newsItem.featured = body.featured;
      if (body.status !== undefined) newsItem.status = body.status;
      if (body.publishedAt !== undefined && body.publishedAt !== '') {
        newsItem.publishedAt = new Date(body.publishedAt);
      }
      await newsItem.save();
      return newsItem;
    });

    sendSuccess(res, savedNewsItem, 'News item updated successfully');
  } catch (error) {
    next(error);
  }
}

export async function deleteNews(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid news item ID format', 400, 'INVALID_IDENTIFIER');
    }

    const newsItem = await News.findByIdAndDelete(id);
    if (!newsItem) {
      throw AppError.notFound(`News item not found with ID '${id}'`);
    }

    sendSuccess(res, { deleted: true, id }, 'News item deleted successfully');
  } catch (error) {
    next(error);
  }
}
