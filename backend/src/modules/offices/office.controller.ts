import { Request, Response, NextFunction } from 'express';
import { Office } from '../../models/Office';
import { sendSuccess } from '../../utils/apiResponse';

export async function getOffices(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawOffices = await Office.find({ status: 'published' })
      .sort({ isHeadquarters: -1, displayOrder: 1 })
      .lean();

    const offices = rawOffices.map((o) => ({
      _id: o._id,
      name: o.name,
      city: o.city,
      state: o.state,
      postalCode: o.postalCode,
      country: o.country,
      address: o.address,
      phone: o.phone,
      email: o.email,
      businessHours: o.businessHours,
      mapUrl: o.mapUrl,
      isHeadquarters: Boolean(o.isHeadquarters),
      displayOrder: o.displayOrder ?? 0,
      updatedAt: o.updatedAt,
    }));

    sendSuccess(res, offices, 'Offices retrieved successfully');
  } catch (error) {
    next(error);
  }
}
