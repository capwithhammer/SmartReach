import mongoose, { type Document, Schema, type Types } from 'mongoose';

export interface ITemplate extends Document {
  workspaceId: Types.ObjectId;
  name: string;
  subject: string;
  htmlBody: string;
  textBody?: string;
  createdAt: Date;
  updatedAt: Date;
}

const templateSchema = new Schema<ITemplate>(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
    },
    htmlBody: {
      type: String,
      required: true,
    },
    textBody: {
      type: String,
    },
  },
  { timestamps: true },
);

templateSchema.index({ workspaceId: 1, createdAt: -1 });

export const TemplateModel = mongoose.model<ITemplate>('Template', templateSchema);
