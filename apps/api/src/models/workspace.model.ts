import mongoose, { type Document, Schema, type Types } from 'mongoose';

export interface IWorkspace extends Document {
  ownerId: Types.ObjectId;
  name: string;
  senderName: string;
  senderEmail: string;
  replyToEmail?: string;
  resendApiKeyEncrypted?: string;
  encryptionKeyVersion: string;
  resendKeyLast4?: string;
  dailySendLimit: number;
  createdAt: Date;
  updatedAt: Date;
}

const workspaceSchema = new Schema<IWorkspace>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    senderName: {
      type: String,
      default: '',
      trim: true,
    },
    senderEmail: {
      type: String,
      default: '',
      lowercase: true,
      trim: true,
    },
    replyToEmail: {
      type: String,
      lowercase: true,
      trim: true,
    },
    resendApiKeyEncrypted: {
      type: String,
    },
    encryptionKeyVersion: {
      type: String,
      default: 'v1',
    },
    resendKeyLast4: {
      type: String,
    },
    dailySendLimit: {
      type: Number,
      default: 100,
      min: 1,
    },
  },
  { timestamps: true },
);

export const WorkspaceModel = mongoose.model<IWorkspace>('Workspace', workspaceSchema);
