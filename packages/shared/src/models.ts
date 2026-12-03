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
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true },
    senderName: { type: String, default: '', trim: true },
    senderEmail: { type: String, default: '', lowercase: true, trim: true },
    replyToEmail: { type: String, lowercase: true, trim: true },
    resendApiKeyEncrypted: { type: String },
    encryptionKeyVersion: { type: String, default: 'v1' },
    resendKeyLast4: { type: String },
    dailySendLimit: { type: Number, default: 100, min: 1 },
  },
  { timestamps: true },
);

export const WorkspaceModel =
  (mongoose.models.Workspace as mongoose.Model<IWorkspace> | undefined) ??
  mongoose.model<IWorkspace>('Workspace', workspaceSchema);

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
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    customFields: { type: Schema.Types.Mixed, default: {} },
    tags: { type: [String], default: [] },
  },
  { timestamps: true },
);

contactSchema.index({ workspaceId: 1, email: 1 }, { unique: true });
contactSchema.index({ workspaceId: 1, tags: 1 });

export const ContactModel =
  (mongoose.models.Contact as mongoose.Model<IContact> | undefined) ??
  mongoose.model<IContact>('Contact', contactSchema);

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
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    templateId: { type: Schema.Types.ObjectId, ref: 'Template' },
    name: { type: String, required: true, trim: true },
    senderName: { type: String, trim: true },
    senderEmail: { type: String, lowercase: true, trim: true },
    replyToEmail: { type: String, lowercase: true, trim: true },
    subjectSnapshot: { type: String, required: true },
    htmlBodySnapshot: { type: String, required: true },
    textBodySnapshot: { type: String },
    audienceFilter: {
      tags: { type: [String], default: [] },
      contactIds: { type: [Schema.Types.ObjectId], ref: 'Contact', default: [] },
      sendToAll: { type: Boolean, default: false },
    },
    status: { type: String, enum: CAMPAIGN_STATUSES, default: 'draft' },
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

export const CampaignModel =
  (mongoose.models.Campaign as mongoose.Model<ICampaign> | undefined) ??
  mongoose.model<ICampaign>('Campaign', campaignSchema);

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
  personalizedSubject?: string;
  personalizedHtmlBody?: string;
  personalizationSource?: 'ai' | 'template_fallback';
  createdAt: Date;
  updatedAt: Date;
}

const campaignRecipientSchema = new Schema<ICampaignRecipient>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    campaignId: { type: Schema.Types.ObjectId, ref: 'Campaign', required: true },
    contactId: { type: Schema.Types.ObjectId, ref: 'Contact', required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    status: { type: String, enum: RECIPIENT_STATUSES, default: 'pending' },
    resendMessageId: { type: String },
    idempotencyKey: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    lastError: { type: String },
    openedAt: { type: Date },
    clickedAt: { type: Date },
    openCount: { type: Number, default: 0 },
    clickCount: { type: Number, default: 0 },
    sentAt: { type: Date },
    deliveredAt: { type: Date },
    personalizedSubject: { type: String },
    personalizedHtmlBody: { type: String },
    personalizationSource: { type: String, enum: ['ai', 'template_fallback'] },
  },
  { timestamps: true },
);

campaignRecipientSchema.index({ campaignId: 1, contactId: 1 }, { unique: true });
campaignRecipientSchema.index({ campaignId: 1, status: 1 });
campaignRecipientSchema.index({ resendMessageId: 1 }, { sparse: true });

export const CampaignRecipientModel =
  (mongoose.models.CampaignRecipient as mongoose.Model<ICampaignRecipient> | undefined) ??
  mongoose.model<ICampaignRecipient>('CampaignRecipient', campaignRecipientSchema);

export const SUPPRESSION_REASONS = ['unsubscribed', 'bounced', 'complained', 'manual'] as const;

export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number];

export interface ISuppression extends Document {
  workspaceId: Types.ObjectId;
  email: string;
  reason: SuppressionReason;
  sourceCampaignId?: Types.ObjectId;
  createdAt: Date;
}

const suppressionSchema = new Schema<ISuppression>({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  reason: { type: String, enum: SUPPRESSION_REASONS, required: true },
  sourceCampaignId: { type: Schema.Types.ObjectId, ref: 'Campaign' },
  createdAt: { type: Date, default: Date.now },
});

suppressionSchema.index({ workspaceId: 1, email: 1 }, { unique: true });

export const SuppressionModel =
  (mongoose.models.Suppression as mongoose.Model<ISuppression> | undefined) ??
  mongoose.model<ISuppression>('Suppression', suppressionSchema);
