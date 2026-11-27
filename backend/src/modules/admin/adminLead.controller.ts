import { Request, Response, NextFunction } from 'express';
import mongoose, { FilterQuery } from 'mongoose';
import { Lead, ILead } from '../../models/Lead';
import { User } from '../../models/User';
import { hasPermission } from '../auth/permissions';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { buildSafeSearchRegex, resolveAllowedSortField } from '../../utils/querySafety';
import {
  adminLeadQuerySchema,
  adminUpdateLeadSchema,
  adminAddNoteSchema,
  adminArchiveLeadSchema,
} from '../leads/leads.validation';

const ALLOWED_LEAD_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'fullName',
  'company',
  'status',
  'priority',
  'urgency',
  'enquiryType',
  'lastContactedAt',
  'closedAt',
] as const;

export async function listLeads(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const query = adminLeadQuerySchema.parse(req.query);
    const filter: FilterQuery<ILead> = {};

    if (query.status && query.status !== 'all') {
      filter.status = query.status;
    }

    if (query.archived === 'archived') {
      filter.isArchived = true;
    } else if (query.archived === 'active') {
      filter.isArchived = { $ne: true };
    }

    if (query.priority && query.priority !== 'all') {
      filter.priority = query.priority;
    }

    if (query.enquiryType && query.enquiryType !== 'all') {
      filter.enquiryType = query.enquiryType.toUpperCase();
    }

    if (query.serviceSlug && query.serviceSlug !== 'all') {
      filter.serviceSlug = query.serviceSlug;
    }

    const searchRegex = buildSafeSearchRegex(query.search, 'search');
    if (searchRegex) {
      filter.$or = [
        { fullName: searchRegex },
        { email: searchRegex },
        { company: searchRegex },
        { phone: searchRegex },
      ];
    }

    const sortOrder = query.order === 'asc' ? 1 : -1;
    const sortField = resolveAllowedSortField(query.sort, ALLOWED_LEAD_SORT_FIELDS, 'createdAt');

    const [leads, total] = await Promise.all([
      Lead.find(filter)
        .populate('assignedTo', 'name email avatar role active')
        .sort({ [sortField]: sortOrder })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean(),
      Lead.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / query.limit) || 1;

    sendSuccess(
      res,
      leads,
      'Leads retrieved successfully',
      200,
      {
        total,
        page: query.page,
        limit: query.limit,
        totalPages,
      }
    );
  } catch (error) {
    next(error);
  }
}

export async function getLeadById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid lead ID format', 400, 'INVALID_IDENTIFIER');
    }

    const lead = await Lead.findById(id)
      .populate('assignedTo', 'name email avatar role active')
      .lean();

    if (!lead) {
      throw AppError.notFound(`Lead not found with ID '${id}'`);
    }

    sendSuccess(res, lead, 'Lead details retrieved successfully');
  } catch (error) {
    next(error);
  }
}

export async function updateLead(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid lead ID format', 400, 'INVALID_IDENTIFIER');
    }

    const body = adminUpdateLeadSchema.parse(req.body);
    const lead = await Lead.findById(id);

    if (!lead) {
      throw AppError.notFound(`Lead not found with ID '${id}'`);
    }

    if (lead.isArchived) {
      throw new AppError(
        'Archived leads are read-only; restore the lead to active status before modifying triage fields.',
        409,
        'LEAD_ARCHIVED'
      );
    }

    if (body.status !== undefined) {
      lead.status = body.status;
      if (body.status === 'CONTACTED' && !lead.lastContactedAt) {
        lead.lastContactedAt = new Date();
      }
      if (['WON', 'LOST', 'CLOSED'].includes(body.status) && !lead.closedAt) {
        lead.closedAt = new Date();
      }
    }

    if (body.priority !== undefined) {
      lead.priority = body.priority;
    }

    if (body.assignedTo !== undefined) {
      if (body.assignedTo === null || body.assignedTo === '') {
        lead.assignedTo = undefined;
      } else if (mongoose.Types.ObjectId.isValid(body.assignedTo)) {
        const assignee = await User.findById(body.assignedTo)
          .select('_id active role')
          .lean();
        if (!assignee) {
          throw new AppError(
            `Assigned administrator not found with ID '${body.assignedTo}'.`,
            404,
            'ASSIGNEE_NOT_FOUND'
          );
        }
        if (!assignee.active) {
          throw new AppError(
            'Cannot assign lead to an inactive administrator account.',
            409,
            'ASSIGNEE_INACTIVE'
          );
        }
        if (!hasPermission(assignee.role, 'leads:manage')) {
          throw new AppError(
            `Administrator role '${assignee.role}' is not eligible for lead management assignments.`,
            422,
            'ASSIGNEE_INELIGIBLE'
          );
        }
        lead.assignedTo = new mongoose.Types.ObjectId(body.assignedTo);
      } else {
        throw new AppError('Invalid assigned user ID format', 400, 'INVALID_IDENTIFIER');
      }
    }

    await lead.save();

    const updated = await Lead.findById(id)
      .populate('assignedTo', 'name email avatar role active')
      .lean();

    sendSuccess(res, updated, 'Lead updated successfully');
  } catch (error) {
    next(error);
  }
}

export async function addLeadNote(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid lead ID format', 400, 'INVALID_IDENTIFIER');
    }

    const body = adminAddNoteSchema.parse(req.body);
    const lead = await Lead.findById(id);

    if (!lead) {
      throw AppError.notFound(`Lead not found with ID '${id}'`);
    }

    if (lead.isArchived) {
      throw new AppError(
        'Archived leads are read-only; restore the lead to active status before modifying triage fields.',
        409,
        'LEAD_ARCHIVED'
      );
    }

    const user = req.user;
    const authorName = user ? user.name : 'Administrator';
    const authorId = user && mongoose.Types.ObjectId.isValid(user.id)
      ? new mongoose.Types.ObjectId(user.id)
      : undefined;

    lead.notes.push({
      author: authorName,
      authorId,
      content: body.content,
      createdAt: new Date(),
    });

    await lead.save();

    const updated = await Lead.findById(id)
      .populate('assignedTo', 'name email avatar role active')
      .lean();

    sendSuccess(res, updated, 'Note added successfully');
  } catch (error) {
    next(error);
  }
}

export async function listAssignableLeadUsers(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const eligibleUsers = await User.find({
      active: true,
      role: { $in: ['SUPER_ADMIN', 'LEAD_MANAGER'] },
    })
      .select('_id name role')
      .sort({ name: 1 })
      .lean();

    sendSuccess(res, eligibleUsers, 'Eligible lead assignees retrieved successfully');
  } catch (error) {
    next(error);
  }
}

export async function archiveLead(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid lead ID format', 400, 'INVALID_IDENTIFIER');
    }

    const { archived } = adminArchiveLeadSchema.parse(req.body);
    const lead = await Lead.findById(id);
    if (!lead) {
      throw AppError.notFound(`Lead not found with ID '${id}'`);
    }

    lead.isArchived = archived;
    if (archived) {
      lead.archivedAt = new Date();
      if (req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id)) {
        lead.archivedBy = new mongoose.Types.ObjectId(req.user.id);
      }
    } else {
      lead.archivedAt = undefined;
      lead.archivedBy = undefined;
    }

    await lead.save();

    const updated = await Lead.findById(id)
      .populate('assignedTo', 'name email avatar role active')
      .lean();

    sendSuccess(
      res,
      updated,
      archived ? 'Lead archived successfully' : 'Lead restored successfully'
    );
  } catch (error) {
    next(error);
  }
}

export async function deleteLead(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid lead ID format', 400, 'INVALID_IDENTIFIER');
    }

    const lead = await Lead.findByIdAndDelete(id);
    if (!lead) {
      throw AppError.notFound(`Lead not found with ID '${id}'`);
    }

    if (lead.isArchived) {
      throw new AppError(
        'Archived leads are read-only; restore the lead to active status before modifying triage fields.',
        409,
        'LEAD_ARCHIVED'
      );
    }

    sendSuccess(res, { id }, 'Lead removed successfully');
  } catch (error) {
    next(error);
  }
}
