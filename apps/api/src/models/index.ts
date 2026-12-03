export { UserModel, type IUser } from './user.model';
export { TemplateModel, type ITemplate } from './template.model';
export {
  EmailEventModel,
  EMAIL_EVENT_TYPES,
  type EmailEventType,
  type IEmailEvent,
} from './emailEvent.model';
export { RefreshTokenModel, type IRefreshToken } from './refreshToken.model';
export { ReplyModel, type IReply } from './reply.model';

export {
  WorkspaceModel,
  ContactModel,
  CampaignModel,
  CampaignRecipientModel,
  SuppressionModel,
  CAMPAIGN_STATUSES,
  RECIPIENT_STATUSES,
  SUPPRESSION_REASONS,
  type IWorkspace,
  type IContact,
  type ICampaign,
  type ICampaignRecipient,
  type ISuppression,
  type CampaignStatus,
  type RecipientStatus,
  type SuppressionReason,
} from '@smartreach/shared';
