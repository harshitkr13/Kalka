import { Request, Response, NextFunction } from 'express';
import { News } from '../../models/News';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { buildSafeSearchRegex } from '../../utils/querySafety';

function projectPublicNews(item: Record<string, unknown>) {
  return {
    _id: item._id,
    title: item.title,
    slug: item.slug,
    summary: item.summary,
    content: item.content,
    category: item.category,
    source: item.source,
    externalUrl: item.externalUrl,
    coverImage: item.coverImage,
    featured: Boolean(item.featured),
    status: item.status,
    publishedAt: item.publishedAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export async function getNews(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { featured, category, limit = 20, page = 1 } = req.query as {
      featured?: string;
      category?: string;
      limit?: number;
      page?: number;
    };

    const now = new Date();
    const filter: Record<string, unknown> = {
      status: 'published',
      $or: [{ publishedAt: { $lte: now } }, { publishedAt: { $exists: false } }, { publishedAt: null }],
    };
    if (featured !== undefined) {
      filter.featured = featured === 'true';
    }
    const categoryRegex = buildSafeSearchRegex(category, 'category');
    if (categoryRegex) {
      filter.category = { $regex: categoryRegex };
    }

    const skip = (page - 1) * limit;
    const [rawNewsItems, total] = await Promise.all([
      News.find(filter).sort({ publishedAt: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
      News.countDocuments(filter),
    ]);

    const newsItems = rawNewsItems.map((item) =>
      projectPublicNews(item as unknown as Record<string, unknown>)
    );

    sendSuccess(res, newsItems, 'News items retrieved successfully', 200, {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    next(error);
  }
}

export async function getNewsBySlug(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    const now = new Date();
    const rawNews = await News.findOne({
      slug: slug.toLowerCase(),
      status: 'published',
      $or: [{ publishedAt: { $lte: now } }, { publishedAt: { $exists: false } }, { publishedAt: null }],
    }).lean();

    if (!rawNews) {
      throw AppError.notFound(`News item not found with slug '${slug}'`);
    }

    sendSuccess(
      res,
      projectPublicNews(rawNews as unknown as Record<string, unknown>),
      'News item retrieved successfully'
    );
  } catch (error) {
    next(error);
  }
}
