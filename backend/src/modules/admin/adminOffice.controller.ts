import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { Office } from '../../models/Office';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { buildSafeSearchRegex, resolveAllowedSortField } from '../../utils/querySafety';
import {
  officePaginationQuerySchema,
  createOfficeSchema,
  updateOfficeSchema,
} from './admin.validation';

const ALLOWED_OFFICE_SORT_FIELDS = [
  'displayOrder',
  'isHeadquarters',
  'name',
  'city',
  'status',
  'createdAt',
  'updatedAt',
] as const;

export async function listAdminOffices(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const query = officePaginationQuerySchema.parse(req.query);
    const filter: Record<string, unknown> = {};

    if (query.status && query.status !== 'all') {
      filter.status = query.status;
    }

    const searchRegex = buildSafeSearchRegex(query.search, 'search');
    if (searchRegex) {
      filter.$or = [
        { name: searchRegex },
        { city: searchRegex },
        { state: searchRegex },
        { country: searchRegex },
        { address: searchRegex },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const sortField = resolveAllowedSortField(query.sort, ALLOWED_OFFICE_SORT_FIELDS, 'displayOrder');
    const sortOrder = query.order === 'asc' ? 1 : -1;

    const [offices, total] = await Promise.all([
      Office.find(filter)
        .sort({ isHeadquarters: -1, [sortField]: sortOrder, createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean(),
      Office.countDocuments(filter),
    ]);

    sendSuccess(res, offices, 'Offices retrieved successfully', 200, {
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    });
  } catch (error) {
    next(error);
  }
}

export async function getAdminOfficeById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid office ID format', 400, 'INVALID_IDENTIFIER');
    }

    const office = await Office.findById(id).lean();
    if (!office) {
      throw AppError.notFound(`Office not found with ID '${id}'`);
    }

    sendSuccess(res, office, 'Office retrieved successfully');
  } catch (error) {
    next(error);
  }
}

export async function createAdminOffice(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = createOfficeSchema.parse(req.body);

    if (body.isHeadquarters && body.status !== 'published') {
      throw new AppError(
        'Only a published office can be designated as the primary headquarters.',
        422,
        'INVALID_PRIMARY_OFFICE_STATE'
      );
    }

    let clearedExistingHq = false;
    if (body.isHeadquarters) {
      await Office.updateMany(
        { isHeadquarters: true },
        { $set: { isHeadquarters: false } }
      );
      clearedExistingHq = true;
    }

    try {
      const created = await Office.create({
        name: body.name,
        city: body.city,
        state: body.state || undefined,
        postalCode: body.postalCode || undefined,
        country: body.country,
        address: body.address,
        phone: body.phone || undefined,
        email: body.email || undefined,
        businessHours: body.businessHours || undefined,
        mapUrl: body.mapUrl || undefined,
        isHeadquarters: body.isHeadquarters,
        displayOrder: body.displayOrder,
        status: body.status,
      });

      sendSuccess(res, created, 'Office created successfully', 201);
    } catch (err) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: number }).code === 11000
      ) {
        throw new AppError(
          'Another primary office update occurred concurrently. Refresh and retry.',
          409,
          'PRIMARY_OFFICE_CONFLICT'
        );
      }
      if (clearedExistingHq) {
        // Non-concurrency write failure after clearing old HQ: state may now have zero HQ until re-assigned.
        throw new AppError(
          'Failed to create replacement headquarters after clearing previous designation; assign a published headquarters again.',
          500,
          'HEADQUARTERS_SWAP_INCOMPLETE'
        );
      }
      throw err;
    }
  } catch (error) {
    next(error);
  }
}

export async function updateAdminOffice(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid office ID format', 400, 'INVALID_IDENTIFIER');
    }

    const body = updateOfficeSchema.parse(req.body);
    const office = await Office.findById(id);
    if (!office) {
      throw AppError.notFound(`Office not found with ID '${id}'`);
    }

    const nextStatus = body.status ?? office.status;
    let nextHq = body.isHeadquarters ?? office.isHeadquarters;

    if (nextStatus !== 'published') {
      if (body.isHeadquarters === true) {
        throw new AppError(
          'Only a published office can be designated as the primary headquarters.',
          422,
          'INVALID_PRIMARY_OFFICE_STATE'
        );
      }
      // Unpublishing or archiving clears primary designation without silently promoting another location
      nextHq = false;
    }

    let clearedExistingHq = false;
    if (nextHq && !office.isHeadquarters) {
      await Office.updateMany(
        { _id: { $ne: office._id }, isHeadquarters: true },
        { $set: { isHeadquarters: false } }
      );
      clearedExistingHq = true;
    }

    if (body.name !== undefined) office.name = body.name;
    if (body.city !== undefined) office.city = body.city;
    if (body.state !== undefined) office.state = body.state || undefined;
    if (body.postalCode !== undefined) office.postalCode = body.postalCode || undefined;
    if (body.country !== undefined) office.country = body.country;
    if (body.address !== undefined) office.address = body.address;
    if (body.phone !== undefined) office.phone = body.phone || undefined;
    if (body.email !== undefined) office.email = body.email || undefined;
    if (body.businessHours !== undefined) office.businessHours = body.businessHours || undefined;
    if (body.mapUrl !== undefined) office.mapUrl = body.mapUrl || undefined;
    if (body.displayOrder !== undefined) office.displayOrder = body.displayOrder;
    office.status = nextStatus;
    office.isHeadquarters = nextHq;

    try {
      const saved = await office.save();
      sendSuccess(res, saved, 'Office updated successfully');
    } catch (err) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: number }).code === 11000
      ) {
        throw new AppError(
          'Another primary office update occurred concurrently. Refresh and retry.',
          409,
          'PRIMARY_OFFICE_CONFLICT'
        );
      }
      if (clearedExistingHq) {
        throw new AppError(
          'Failed to promote replacement headquarters after clearing previous designation; assign a published headquarters again.',
          500,
          'HEADQUARTERS_SWAP_INCOMPLETE'
        );
      }
      throw err;
    }
  } catch (error) {
    next(error);
  }
}

export async function deleteAdminOffice(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid office ID format', 400, 'INVALID_IDENTIFIER');
    }

    const deleted = await Office.findByIdAndDelete(id);
    if (!deleted) {
      throw AppError.notFound(`Office not found with ID '${id}'`);
    }

    sendSuccess(res, { deleted: true, id }, 'Office removed successfully');
  } catch (error) {
    next(error);
  }
}
