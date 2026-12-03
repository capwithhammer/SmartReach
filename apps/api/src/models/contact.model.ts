import mongoose, { type Document, Schema, type Types } from 'mongoose';

export interface IContact extends Document {
  workspaceId: Types.ObjectId;
  email: string;
  firstName?: string;
  lastName?: string;
  customFields: Record<string, string>;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

const contactSchema = new Schema<IContact>(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    firstName: {
      type: String,
      trim: true,
    },
    lastName: {
      type: String,
      trim: true,
    },
    customFields: {
      type: Schema.Types.Mixed,
      default: {},
    },
    tags: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true },
);

contactSchema.index({ workspaceId: 1, email: 1 }, { unique: true });
contactSchema.index({ workspaceId: 1, tags: 1 });

export const ContactModel = mongoose.model<IContact>('Contact', contactSchema);
