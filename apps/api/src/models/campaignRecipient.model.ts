import mongoose, { type Document, Schema, type Types } from 'mongoose';

export const RECIPIENT_STATUSES = [
  'pending',
  'queued',
  'sending',
  'sent',
  'delivered',
  'bounced',
  'complained',
  'failed',
  'suppressed',
  'cancelled',
] as const;

export type RecipientStatus = (typeof RECIPIENT_STATUSES)[number];

export interface ICampaignRecipient extends Document {
  workspaceId: Types.ObjectId;
  campaignId: Types.ObjectId;
  contactId: Types.ObjectId;
  email: string;
  status: RecipientStatus;
  resendMessageId?: string;
  idempotencyKey: string;
  attempts: number;
  lastError?: string;
  openedAt?: Date;
  clickedAt?: Date;
  openCount: number;
  clickCount: number;
  sentAt?: Date;
  deliveredAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const campaignRecipientSchema = new Schema<ICampaignRecipient>(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: 'Campaign',
      required: true,
    },
    contactId: {
      type: Schema.Types.ObjectId,
      ref: 'Contact',
      required: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: RECIPIENT_STATUSES,
      default: 'pending',
    },
    resendMessageId: { type: String },
    idempotencyKey: {
      type: String,
      required: true,
    },
    attempts: { type: Number, default: 0 },
    lastError: { type: String },
    openedAt: { type: Date },
    clickedAt: { type: Date },
    openCount: { type: Number, default: 0 },
    clickCount: { type: Number, default: 0 },
    sentAt: { type: Date },
    deliveredAt: { type: Date },
  },
  { timestamps: true },
);

campaignRecipientSchema.index({ campaignId: 1, contactId: 1 }, { unique: true });
campaignRecipientSchema.index({ campaignId: 1, status: 1 });
campaignRecipientSchema.index({ resendMessageId: 1 }, { sparse: true });

export const CampaignRecipientModel = mongoose.model<ICampaignRecipient>(
  'CampaignRecipient',
  campaignRecipientSchema,
);
