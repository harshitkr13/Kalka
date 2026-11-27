import { Schema, model, Document } from 'mongoose';

export interface IIndustry extends Document {
  name: string;
  slug: string;
  sectorTag?: string;
  heroExcerpt?: string;
  description: string;
  keyChallenges?: string[];
  strategicApproach?: string;
  heroImage?: string;
  relatedServices: string[];
  caseStudies: string[];
  featured: boolean;
  displayOrder: number;
  seoTitle?: string;
  seoDescription?: string;
  status: 'published' | 'draft' | 'archived';
  createdAt: Date;
  updatedAt: Date;
}

const IndustrySchema = new Schema<IIndustry>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    sectorTag: { type: String, trim: true },
    heroExcerpt: { type: String, trim: true },
    description: { type: String, required: true, trim: true },
    keyChallenges: [{ type: String, trim: true }],
    strategicApproach: { type: String, trim: true },
    heroImage: { type: String, trim: true },
    relatedServices: [{ type: String, trim: true }],
    caseStudies: [{ type: String, trim: true }],
    featured: { type: Boolean, default: false, index: true },
    displayOrder: { type: Number, default: 0, index: true },
    seoTitle: { type: String, trim: true },
    seoDescription: { type: String, trim: true },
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

export const Industry = model<IIndustry>('Industry', IndustrySchema);
