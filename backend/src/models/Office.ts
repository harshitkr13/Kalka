import { Schema, model, Document } from 'mongoose';

export interface IOffice extends Document {
  name: string;
  city: string;
  state?: string;
  postalCode?: string;
  country: string;
  address: string;
  phone?: string;
  email?: string;
  businessHours?: string;
  mapUrl?: string;
  isHeadquarters: boolean;
  displayOrder: number;
  status: 'published' | 'draft' | 'archived';
  createdAt: Date;
  updatedAt: Date;
}

const OfficeSchema = new Schema<IOffice>(
  {
    name: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, trim: true },
    postalCode: { type: String, trim: true },
    country: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, trim: true },
    businessHours: { type: String, trim: true },
    mapUrl: { type: String, trim: true },
    isHeadquarters: { type: Boolean, default: false },
    displayOrder: { type: Number, default: 0, index: true },
    status: {
      type: String,
      enum: ['published', 'draft', 'archived'],
      default: 'published',
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        const { __v: _v, ...clean } = ret;
        return clean;
      },
    },
  }
);

OfficeSchema.index(
  { isHeadquarters: 1 },
  {
    unique: true,
    partialFilterExpression: { isHeadquarters: true },
  }
);

export const Office = model<IOffice>('Office', OfficeSchema);
