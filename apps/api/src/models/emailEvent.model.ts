import mongoose, { type Document, Schema, type Types } from 'mongoose';

export const EMAIL_EVENT_TYPES = [
  'email.sent',
  'email.delivered',
  'email.delivery_delayed',
  'email.bounced',
  'email.complained',
  'email.opened',
  'email.clicked',
] as const;

export type EmailEventType = (typeof EMAIL_EVENT_TYPES)[number];

export interface IEmailEvent extends Document {
  workspaceId: Types.ObjectId;
  campaignId?: Types.ObjectId;
  recipientId?: Types.ObjectId;
  resendMessageId: string;
  svixId: string;
  eventType: EmailEventType;
  payload?: Record<string, unknown>;
  occurredAt: Date;
  createdAt: Date;
}

const emailEventSchema = new Schema<IEmailEvent>(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: 'Campaign',
    },
    recipientId: {
      type: Schema.Types.ObjectId,
      ref: 'CampaignRecipient',
    },
    resendMessageId: {
      type: String,
      required: true,
    },
    svixId: {
      type: String,
      required: true,
    },
    eventType: {
      type: String,
      enum: EMAIL_EVENT_TYPES,
      required: true,
    },
    payload: {
      type: Schema.Types.Mixed,
    },
    occurredAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

emailEventSchema.index({ svixId: 1 }, { unique: true });
emailEventSchema.index({ workspaceId: 1, campaignId: 1, occurredAt: -1 });

export const EmailEventModel = mongoose.model<IEmailEvent>('EmailEvent', emailEventSchema);
