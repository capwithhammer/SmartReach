import mongoose, { type Document, Schema, type Types } from 'mongoose';

export const CAMPAIGN_STATUSES = [
  'draft',
  'scheduled',
  'queued',
  'sending',
  'paused',
  'completed',
  'failed',
  'cancelled',
] as const;

export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export interface ICampaign extends Document {
  workspaceId: Types.ObjectId;
  templateId?: Types.ObjectId;
  name: string;
  senderName?: string;
  senderEmail?: string;
  replyToEmail?: string;
  subjectSnapshot: string;
  htmlBodySnapshot: string;
  textBodySnapshot?: string;
  audienceFilter: {
    tags: string[];
    contactIds: Types.ObjectId[];
    sendToAll: boolean;
  };
  status: CampaignStatus;
  scheduledAt?: Date;
  startedAt?: Date;
  completedAt?: Date;
  stats: {
    total: number;
    queued: number;
    sent: number;
    delivered: number;
    bounced: number;
    complained: number;
    failed: number;
    suppressed: number;
    opened: number;
    clicked: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

const campaignSchema = new Schema<ICampaign>(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    templateId: {
      type: Schema.Types.ObjectId,
      ref: 'Template',
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    senderName: {
      type: String,
      trim: true,
    },
    senderEmail: {
      type: String,
      lowercase: true,
      trim: true,
    },
    replyToEmail: {
      type: String,
      lowercase: true,
      trim: true,
    },
    subjectSnapshot: {
      type: String,
      required: true,
    },
    htmlBodySnapshot: {
      type: String,
      required: true,
    },
    textBodySnapshot: {
      type: String,
    },
    audienceFilter: {
      tags: { type: [String], default: [] },
      contactIds: { type: [Schema.Types.ObjectId], ref: 'Contact', default: [] },
      sendToAll: { type: Boolean, default: false },
    },
    status: {
      type: String,
      enum: CAMPAIGN_STATUSES,
      default: 'draft',
    },
    scheduledAt: { type: Date },
    startedAt: { type: Date },
    completedAt: { type: Date },
    stats: {
      total: { type: Number, default: 0 },
      queued: { type: Number, default: 0 },
      sent: { type: Number, default: 0 },
      delivered: { type: Number, default: 0 },
      bounced: { type: Number, default: 0 },
      complained: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      suppressed: { type: Number, default: 0 },
      opened: { type: Number, default: 0 },
      clicked: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

campaignSchema.index({ workspaceId: 1, status: 1, createdAt: -1 });

export const CampaignModel = mongoose.model<ICampaign>('Campaign', campaignSchema);
