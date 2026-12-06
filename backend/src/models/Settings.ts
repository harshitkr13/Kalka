import { Schema, model, Document, Types } from 'mongoose';

export interface ISettings extends Document {
  singletonKey?: string;
  siteName: string;
  siteTagline: string;
  siteDescription?: string;
  contactEmail: string;
  contactPhone: string;
  whatsappNumber?: string;
  businessHours?: string;
  primaryOffice: string;
  socialLinks: {
    linkedin?: string;
    twitter?: string;
    instagram?: string;
    youtube?: string;
    facebook?: string;
  };
  seoDefaults: {
    title: string;
    description: string;
    ogImage?: string;
  };
  isMaintenanceMode: boolean;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const SettingsSchema = new Schema<ISettings>(
  {
    singletonKey: { type: String, default: 'global', immutable: true },
    siteName: { type: String, default: 'Kalka Co. Media Consultancy', trim: true },
    siteTagline: { type: String, default: 'Strategic Communication. Lasting Impact.', trim: true },
    siteDescription: {
      type: String,
      default:
        'Kalka Co. Media Consultancy is a strategic communications and public relations consultancy focused on helping businesses, brands, organizations and industry leaders build visibility, strengthen reputation and create meaningful engagement through strategic communication, media relations and reputation management.',
      trim: true,
    },
    contactEmail: { type: String, default: 'kalkacomediaconsultancy@gmail.com', trim: true },
    contactPhone: { type: String, default: '+91 87450 01570 / +91 76830 15257', trim: true },
    whatsappNumber: { type: String, default: '+91 87450 01570', trim: true },
    businessHours: { type: String, default: '09:30 AM – 06:30 PM IST', trim: true },
    primaryOffice: { type: String, default: 'Faridabad, Haryana 121003', trim: true },
    socialLinks: {
      linkedin: { type: String, trim: true },
      twitter: { type: String, trim: true },
      instagram: { type: String, trim: true },
      youtube: { type: String, trim: true },
      facebook: { type: String, trim: true },
    },
    seoDefaults: {
      title: {
        type: String,
        default: 'Kalka Co. Media Consultancy — Strategic Communication. Lasting Impact.',
        trim: true,
      },
      description: {
        type: String,
        default:
          'Kalka Co. Media Consultancy is a strategic communications and public relations consultancy focused on helping businesses, brands, organizations and industry leaders build visibility, strengthen reputation and create meaningful engagement through strategic communication, media relations and reputation management.',
        trim: true,
      },
      ogImage: { type: String, trim: true },
    },
    isMaintenanceMode: { type: Boolean, default: false },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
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

SettingsSchema.index(
  { singletonKey: 1 },
  {
    unique: true,
    partialFilterExpression: { singletonKey: 'global' },
  }
);

export const Settings = model<ISettings>('Settings', SettingsSchema);
