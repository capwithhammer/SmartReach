import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';
import {
  CAMPAIGN_STATUSES,
  CampaignModel,
  CampaignRecipientModel,
  ContactModel,
  EMAIL_EVENT_TYPES,
  EmailEventModel,
  RECIPIENT_STATUSES,
  RefreshTokenModel,
  SUPPRESSION_REASONS,
  SuppressionModel,
  TemplateModel,
  UserModel,
  WorkspaceModel,
} from '../src/models';

const TEST_MONGO_URI =
  process.env.MONGODB_URI_TEST ?? 'mongodb://127.0.0.1:27017/smartreach_phase3_test';

describe('Mongoose models, validation, and indexes', () => {
  let mongoAvailable = false;

  before(async () => {
    try {
      await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
      mongoAvailable = true;
    } catch (err) {
      console.warn(
        '[models.test] MongoDB unavailable:',
        err instanceof Error ? err.message : String(err),
      );
      mongoAvailable = false;
    }
  });

  after(async () => {
    if (mongoAvailable) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it('validates required fields and enums on models', () => {
    const invalidCampaign = new CampaignModel({ status: 'invalid-status' });
    const campaignErr = invalidCampaign.validateSync();
    assert.ok(campaignErr?.errors.status);
    assert.ok(campaignErr?.errors.workspaceId);

    const invalidRecipient = new CampaignRecipientModel({ status: 'unknown' });
    const recipientErr = invalidRecipient.validateSync();
    assert.ok(recipientErr?.errors.status);

    const invalidSuppression = new SuppressionModel({ reason: 'other' });
    const suppressionErr = invalidSuppression.validateSync();
    assert.ok(suppressionErr?.errors.reason);

    const invalidEvent = new EmailEventModel({ eventType: 'email.unknown' });
    const eventErr = invalidEvent.validateSync();
    assert.ok(eventErr?.errors.eventType);

    assert.ok(CAMPAIGN_STATUSES.includes('cancelled'));
    assert.ok(RECIPIENT_STATUSES.includes('cancelled'));
    assert.ok(SUPPRESSION_REASONS.includes('unsubscribed'));
    assert.ok(EMAIL_EVENT_TYPES.includes('email.bounced'));
  });

  it('defines expected compound and unique indexes on schemas', () => {
    const contactIndexes = ContactModel.schema.indexes();
    assert.ok(
      contactIndexes.some(
        ([fields, opts]) => fields.workspaceId === 1 && fields.email === 1 && opts.unique,
      ),
    );
    assert.ok(contactIndexes.some(([fields]) => fields.workspaceId === 1 && fields.tags === 1));

    const recipientIndexes = CampaignRecipientModel.schema.indexes();
    assert.ok(
      recipientIndexes.some(
        ([fields, opts]) => fields.campaignId === 1 && fields.contactId === 1 && opts.unique,
      ),
    );
    assert.ok(
      recipientIndexes.some(([fields, opts]) => fields.resendMessageId === 1 && opts.sparse),
    );

    const suppressionIndexes = SuppressionModel.schema.indexes();
    assert.ok(
      suppressionIndexes.some(
        ([fields, opts]) => fields.workspaceId === 1 && fields.email === 1 && opts.unique,
      ),
    );

    const eventIndexes = EmailEventModel.schema.indexes();
    assert.ok(eventIndexes.some(([fields, opts]) => fields.svixId === 1 && opts.unique));

    const tokenIndexes = RefreshTokenModel.schema.indexes();
    assert.ok(
      tokenIndexes.some(
        ([fields, opts]) => fields.expiresAt === 1 && opts.expireAfterSeconds === 0,
      ),
    );
  });

  it('syncs indexes to MongoDB cleanly when database is available', async (t) => {
    if (!mongoAvailable) {
      t.skip('MongoDB not available');
      return;
    }

    const models = [
      UserModel,
      WorkspaceModel,
      ContactModel,
      TemplateModel,
      CampaignModel,
      CampaignRecipientModel,
      SuppressionModel,
      EmailEventModel,
      RefreshTokenModel,
    ];

    await Promise.all(models.map((model) => model.syncIndexes()));
    const contactDbIndexes = await ContactModel.collection.indexes();
    assert.ok(
      contactDbIndexes.some(
        (idx) => idx.unique && idx.key.workspaceId === 1 && idx.key.email === 1,
      ),
    );
  });
});
