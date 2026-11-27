import { Request, Response, NextFunction } from 'express';
import { Blog } from '../../models/Blog';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { buildSafeSearchRegex } from '../../utils/querySafety';

export async function getBlogs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { featured, category, tag, search, limit = 20, page = 1 } = req.query as {
      featured?: string;
      category?: string;
      tag?: string;
      search?: string;
      limit?: number;
      page?: number;
    };

    const now = new Date();
    const andConditions: Record<string, unknown>[] = [
      { $or: [{ publishedAt: { $lte: now } }, { publishedAt: { $exists: false } }, { publishedAt: null }] },
    ];

    const filter: Record<string, unknown> = { status: 'published' };
    if (featured !== undefined) {
      filter.featured = featured === 'true';
    }
    const categoryRegex = buildSafeSearchRegex(category, 'category');
    if (categoryRegex) {
      filter.category = { $regex: categoryRegex };
    }
    const tagRegex = buildSafeSearchRegex(tag, 'tag');
    if (tagRegex) {
      filter.tags = { $in: [tagRegex] };
    }
    const searchRegex = buildSafeSearchRegex(search, 'search');
    if (searchRegex) {
      andConditions.push({
        $or: [
          { title: searchRegex },
          { subtitle: searchRegex },
          { excerpt: searchRegex },
          { category: searchRegex },
          { tags: { $in: [searchRegex] } },
        ],
      });
    }
    filter.$and = andConditions;

    const skip = (page - 1) * limit;
    const [blogs, total] = await Promise.all([
      Blog.find(filter).sort({ publishedAt: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
      Blog.countDocuments(filter),
    ]);

    sendSuccess(res, blogs, 'Blogs retrieved successfully', 200, {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    next(error);
  }
}

export async function getBlogBySlug(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    const now = new Date();
    const blog = await Blog.findOne({
      slug: slug.toLowerCase(),
      status: 'published',
      $or: [{ publishedAt: { $lte: now } }, { publishedAt: { $exists: false } }, { publishedAt: null }],
    }).lean();

    if (!blog) {
      throw AppError.notFound(`Blog article not found with slug '${slug}'`);
    }

    sendSuccess(res, blog, 'Blog retrieved successfully');
  } catch (error) {
    next(error);
  }
}
