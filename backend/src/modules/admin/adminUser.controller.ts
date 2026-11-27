import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { User } from '../../models/User';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import { buildSafeSearchRegex } from '../../utils/querySafety';
import { adminUserQuerySchema, adminUpdateUserSchema } from './admin.validation';

const SAFE_ADMIN_USER_PROJECTION = '_id name email avatar role active lastLoginAt createdAt updatedAt';

export async function listAdminUsers(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const query = adminUserQuerySchema.parse(req.query);
    const filter: Record<string, unknown> = {};

    if (query.role !== 'all') {
      filter.role = query.role;
    }

    if (query.active !== 'all') {
      filter.active = query.active === 'true';
    }

    const searchRegex = buildSafeSearchRegex(query.search, 'search');
    if (searchRegex) {
      filter.$or = [{ name: searchRegex }, { email: searchRegex }];
    }

    const skip = (query.page - 1) * query.limit;
    const [users, total] = await Promise.all([
      User.find(filter)
        .select(SAFE_ADMIN_USER_PROJECTION)
        .sort({ role: 1, createdAt: 1 })
        .skip(skip)
        .limit(query.limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    sendSuccess(res, users, 'Administrator accounts retrieved successfully', 200, {
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    });
  } catch (error) {
    next(error);
  }
}

export async function getAdminUserById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid user ID format', 400, 'INVALID_IDENTIFIER');
    }

    const user = await User.findById(id).select(SAFE_ADMIN_USER_PROJECTION).lean();
    if (!user) {
      throw AppError.notFound(`Administrator account not found with ID '${id}'`);
    }

    sendSuccess(res, user, 'Administrator account retrieved successfully');
  } catch (error) {
    next(error);
  }
}

export async function updateAdminUser(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid user ID format', 400, 'INVALID_IDENTIFIER');
    }

    const body = adminUpdateUserSchema.parse(req.body);
    const target = await User.findById(id).select(SAFE_ADMIN_USER_PROJECTION).lean();
    if (!target) {
      throw AppError.notFound(`Administrator account not found with ID '${id}'`);
    }

    const actorId = req.user?.id ? String(req.user.id) : '';
    const isSelf = actorId === String(target._id);

    if (isSelf && body.role !== undefined && body.role !== 'SUPER_ADMIN') {
      throw new AppError(
        'Administrators cannot demote their own SUPER_ADMIN account.',
        409,
        'CANNOT_DEMOTE_SELF'
      );
    }

    if (isSelf && body.active === false) {
      throw new AppError(
        'Administrators cannot deactivate their own active session account.',
        409,
        'CANNOT_DEACTIVATE_SELF'
      );
    }

    const nextRole = body.role ?? target.role;
    const nextActive = body.active ?? target.active;
    const reducesSuperAdminPool =
      target.role === 'SUPER_ADMIN' && (nextRole !== 'SUPER_ADMIN' || nextActive === false);

    if (reducesSuperAdminPool) {
      throw new AppError(
        'Demoting or deactivating SUPER_ADMIN accounts via the administrative API is disabled to prevent concurrent multi-instance lockout; manage SUPER_ADMIN revocation via controlled database governance.',
        409,
        'SUPER_ADMIN_MUTATION_DISABLED'
      );
    }

    const filter: Record<string, unknown> = {
      _id: target._id,
      role: nextRole !== 'SUPER_ADMIN' || nextActive === false ? { $ne: 'SUPER_ADMIN' } : target.role,
      active: target.active,
    };

    const updated = await User.findOneAndUpdate(
      filter,
      {
        $set: {
          role: nextRole,
          active: nextActive,
        },
      },
      { new: true }
    )
      .select(SAFE_ADMIN_USER_PROJECTION)
      .lean();

    if (!updated) {
      throw new AppError(
        'Account state changed concurrently. Refresh and retry.',
        409,
        'USER_UPDATE_CONFLICT'
      );
    }

    logger.info('[AdminUsers] Administrator account governance updated', {
      actorId,
      targetUserId: String(target._id),
      previousRole: target.role,
      nextRole,
      previousActive: target.active,
      nextActive,
    });

    sendSuccess(res, updated, 'Administrator account updated successfully');
  } catch (error) {
    next(error);
  }
}
