import mongoose, { type Document, Schema, type Types } from 'mongoose';

export interface IReply extends Document {
  workspaceId: Types.ObjectId;
  contactId?: Types.ObjectId;
  campaignId?: Types.ObjectId;
  fromEmail: string;
  toEmail?: string;
  subject: string;
  textBody?: string;
  htmlBody?: string;
  svixId?: string;
  isRead: boolean;
  receivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const replySchema = new Schema<IReply>(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    contactId: {
      type: Schema.Types.ObjectId,
      ref: 'Contact',
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: 'Campaign',
    },
    fromEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    toEmail: {
      type: String,
      lowercase: true,
      trim: true,
    },
    subject: {
      type: String,
      default: '(No Subject)',
      trim: true,
    },
    textBody: {
      type: String,
    },
    htmlBody: {
      type: String,
    },
    svixId: {
      type: String,
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    receivedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true },
);

replySchema.index({ workspaceId: 1, receivedAt: -1 });
replySchema.index({ workspaceId: 1, isRead: 1 });
replySchema.index({ svixId: 1 }, { unique: true, sparse: true });

export const ReplyModel = mongoose.model<IReply>('Reply', replySchema);
