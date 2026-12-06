import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { Gallery } from '../../models/Gallery';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { hasPermission } from '../auth/permissions';
import { buildSafeSearchRegex, resolveAllowedSortField } from '../../utils/querySafety';
import { withMediaReferenceLease } from '../../services/media/mediaUsage.service';
import {
  paginationQuerySchema,
  createGallerySchema,
  updateGallerySchema,
} from './admin.validation';

const ALLOWED_GALLERY_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'title',
  'category',
  'displayOrder',
  'status',
  'featured',
] as const;

export async function listGalleryItems(req: Request, res: Response, next: NextFunction): Promise<void> {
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
        { caption: searchRegex },
        { category: searchRegex },
        { filename: searchRegex },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const sortField = resolveAllowedSortField(query.sort, ALLOWED_GALLERY_SORT_FIELDS, 'createdAt');
    const sortOrder = query.order === 'asc' ? 1 : -1;

    const [items, total] = await Promise.all([
      Gallery.find(filter)
        .sort({ [sortField]: sortOrder })
        .skip(skip)
        .limit(query.limit)
        .lean(),
      Gallery.countDocuments(filter),
    ]);

    const formattedItems = items.map((item) => ({
      ...item,
      url: item.imageUrl,
    }));

    sendSuccess(res, formattedItems, 'Gallery items retrieved successfully', 200, {
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    });
  } catch (error) {
    next(error);
  }
}

export async function getGalleryItemById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid gallery item ID format', 400, 'INVALID_IDENTIFIER');
    }

    const item = await Gallery.findById(id).lean();
    if (!item) {
      throw AppError.notFound(`Gallery item not found with ID '${id}'`);
    }

    sendSuccess(res, { ...item, url: item.imageUrl }, 'Gallery item retrieved successfully');
  } catch (error) {
    next(error);
  }
}

export async function createGalleryItem(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = createGallerySchema.parse(req.body);

    if (body.status === 'published' && req.user) {
      if (!hasPermission(req.user.role, 'content:publish')) {
        throw AppError.forbidden('Publishing content requires content:publish permission. Save as draft instead.');
      }
    }

    const item = await withMediaReferenceLease([body.imageUrl], () => Gallery.create(body));
    const itemObj = item.toObject();
    sendSuccess(res, { ...itemObj, url: itemObj.imageUrl }, 'Gallery item created successfully', 201);
  } catch (error) {
    next(error);
  }
}

export async function updateGalleryItem(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid gallery item ID format', 400, 'INVALID_IDENTIFIER');
    }

    const body = updateGallerySchema.parse(req.body);
    const item = await Gallery.findById(id);
    if (!item) {
      throw AppError.notFound(`Gallery item not found with ID '${id}'`);
    }

    if (req.user && (body.status === 'published' || item.status === 'published')) {
      if (!hasPermission(req.user.role, 'content:publish')) {
        throw AppError.forbidden('Modifying or publishing published content requires content:publish permission');
      }
    }

    await withMediaReferenceLease([body.imageUrl ?? item.imageUrl], async () => {
      Object.assign(item, body);
      await item.save();
    });
    const itemObj = item.toObject();

    sendSuccess(res, { ...itemObj, url: itemObj.imageUrl }, 'Gallery item updated successfully');
  } catch (error) {
    next(error);
  }
}

export async function deleteGalleryItem(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid gallery item ID format', 400, 'INVALID_IDENTIFIER');
    }

    const item = await Gallery.findByIdAndDelete(id);
    if (!item) {
      throw AppError.notFound(`Gallery item not found with ID '${id}'`);
    }

    sendSuccess(res, { deleted: true, id }, 'Gallery item deleted successfully');
  } catch (error) {
    next(error);
  }
}
