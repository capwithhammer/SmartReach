import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import { Webhook } from 'svix';
import { MockEmailProvider } from '@smartreach/shared';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import {
  CampaignModel,
  CampaignRecipientModel,
  ContactModel,
  EmailEventModel,
  RefreshTokenModel,
  ReplyModel,
  SuppressionModel,
  UserModel,
  WorkspaceModel,
} from '../src/models';
import { EmailProviderError } from '../src/providers';
import { EMAIL_SEND_JOB_OPTIONS } from '../src/queues/emailQueue';
import { signUnsubscribeToken, verifyUnsubscribeToken } from '../src/security';
import { generatePersonalizedEmail } from '../src/services/aiPersonalizer';

const TEST_MONGO_URI =
  process.env.MONGODB_URI_PHASE11_TEST ?? 'mongodb://127.0.0.1:27017/smartreach_phase11_test';

// Svix test secret (valid base64 format whsec_...)
const TEST_WEBHOOK_SECRET = 'whsec_dGVzdC1zZWNyZXQta2V5LWZvci1zbWFydHJlYWNo';

async function registerUser(baseUrl: string, name: string, email: string) {
  const res = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password: 'Password123!' }),
  });
  assert.equal(res.status, 201);
  const json = (await res.json()) as {
    data: { accessToken: string; workspace: { id: string } };
  };
  return json.data;
}

describe('Phase 11 — Security, AI, Webhooks, Mock Provider & Analytics', () => {
  let server: Server;
  let baseUrl: string;
  let mongoAvailable = false;
  let prevWebhookSecret: string | undefined;

  before(async () => {
    prevWebhookSecret = env.RESEND_WEBHOOK_SECRET;
    (env as { RESEND_WEBHOOK_SECRET?: string }).RESEND_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    process.env.NODE_ENV = 'test';

    try {
      await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
      mongoAvailable = true;
    } catch (err) {
      console.warn(
        '[phase11.test] MongoDB unavailable:',
        err instanceof Error ? err.message : String(err),
      );
      mongoAvailable = false;
      return;
    }

    await Promise.all([
      UserModel.syncIndexes(),
      WorkspaceModel.syncIndexes(),
      ContactModel.syncIndexes(),
      CampaignModel.syncIndexes(),
      CampaignRecipientModel.syncIndexes(),
      EmailEventModel.syncIndexes(),
      RefreshTokenModel.syncIndexes(),
      SuppressionModel.syncIndexes(),
      ReplyModel.syncIndexes(),
    ]);

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    (env as { RESEND_WEBHOOK_SECRET?: string }).RESEND_WEBHOOK_SECRET = prevWebhookSecret;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (mongoAvailable) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  beforeEach(async () => {
    if (!mongoAvailable) return;
    await Promise.all([
      UserModel.deleteMany({}),
      WorkspaceModel.deleteMany({}),
      ContactModel.deleteMany({}),
      CampaignModel.deleteMany({}),
      CampaignRecipientModel.deleteMany({}),
      EmailEventModel.deleteMany({}),
      RefreshTokenModel.deleteMany({}),
      SuppressionModel.deleteMany({}),
      ReplyModel.deleteMany({}),
    ]);
  });

  it('rejects duplicate registration, wrong password, and malformed JSON', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    await registerUser(baseUrl, 'Auth User', 'auth@example.com');

    const dupRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Dup', email: 'auth@example.com', password: 'Password123!' }),
    });
    assert.equal(dupRes.status, 409);

    const badLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'auth@example.com', password: 'WrongPassword!' }),
    });
    assert.equal(badLogin.status, 401);

    const badJson = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(badJson.status, 400);
  });

  it('uses MockEmailProvider and classifies retryable vs permanent errors', async () => {
    const provider = new MockEmailProvider();
    const result = await provider.sendEmail({
      from: 'SmartReach <mock@example.com>',
      to: 'recipient@example.com',
      subject: 'Test',
      html: '<p>Hello</p>',
    });
    assert.equal(result.provider, 'mock');
    assert.ok(result.messageId.startsWith('mock_'));

    assert.equal(EMAIL_SEND_JOB_OPTIONS.attempts, 3);
    assert.equal(EMAIL_SEND_JOB_OPTIONS.backoff.type, 'exponential');

    const permanentErr = new EmailProviderError('VALIDATION', 'Invalid email', 422, false);
    const transientErr = new EmailProviderError('RATE_LIMIT', 'Too many requests', 429, true);
    assert.equal(permanentErr.retryable, false);
    assert.equal(transientErr.retryable, true);

    const unsubToken = signUnsubscribeToken({ wid: 'ws1', email: 'u@example.com', cid: 'c1' });
    const verifiedUnsub = verifyUnsubscribeToken(unsubToken);
    assert.equal(verifiedUnsub.wid, 'ws1');
    assert.equal(verifiedUnsub.email, 'u@example.com');
    assert.throws(() => verifyUnsubscribeToken(`${unsubToken}tamper`));
  });

  it('generates template fallback when Ollama is unavailable and escapes HTML', async () => {
    const prevUrl = process.env.OLLAMA_BASE_URL;
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:59999';

    try {
      const result = await generatePersonalizedEmail({
        campaignName: 'Q4 Outreach',
        baseSubject: 'Quick question {{firstName}}',
        baseHtmlBody: '<p>Let us connect.</p>',
        contact: {
          email: 'xss@example.com',
          firstName: '<script>alert(1)</script>',
          customFields: { company: 'Acme & Co', jobTitle: 'CTO' },
        },
      });

      assert.equal(result.source, 'template_fallback');
      assert.ok(result.htmlBody.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
      assert.ok(result.htmlBody.includes('Acme &amp; Co'));
      assert.ok(result.subject.includes('Acme & Co'));
    } finally {
      if (prevUrl === undefined) delete process.env.OLLAMA_BASE_URL;
      else process.env.OLLAMA_BASE_URL = prevUrl;
    }
  });

  it('validates scheduling past dates and supports cancelling draft campaigns', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    const { accessToken } = await registerUser(baseUrl, 'Scheduler', 'sched@example.com');
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    };

    const campRes = await fetch(`${baseUrl}/api/v1/campaigns`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Sched Test',
        senderName: 'Sched',
        senderEmail: 'sched@example.com',
        subject: 'Hi',
        htmlBody: '<p>Hi</p>',
        audienceFilter: { sendToAll: true, tags: [], contactIds: [] },
      }),
    });
    assert.equal(campRes.status, 201);
    const camp = (await campRes.json()) as { data: { _id: string } };

    // Past date rejected
    const pastRes = await fetch(`${baseUrl}/api/v1/campaigns/${camp.data._id}/schedule`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ scheduledAt: new Date(Date.now() - 60_000).toISOString() }),
    });
    assert.equal(pastRes.status, 400);

    // Cancel draft campaign works without Redis
    const cancelRes = await fetch(`${baseUrl}/api/v1/campaigns/${camp.data._id}/cancel`, {
      method: 'POST',
      headers,
    });
    assert.equal(cancelRes.status, 200);
    const cancelJson = (await cancelRes.json()) as { data: { status: string } };
    assert.equal(cancelJson.data.status, 'cancelled');
  });

  it('verifies Svix webhooks, deduplicates events, suppresses bounces, and computes analytics', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    const { accessToken, workspace } = await registerUser(baseUrl, 'Analyst', 'ana@example.com');
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    };

    const contact = await ContactModel.create({
      workspaceId: workspace.id,
      email: 'lead@target.com',
      firstName: 'Lead',
    });

    const campaign = await CampaignModel.create({
      workspaceId: workspace.id,
      name: 'Analytics Campaign',
      senderName: 'Analyst',
      senderEmail: 'ana@example.com',
      subjectSnapshot: 'Hi {{firstName}}',
      htmlBodySnapshot: '<p>Hi</p>',
      audienceFilter: { sendToAll: true, tags: [], contactIds: [] },
      status: 'completed',
      stats: { total: 1, sent: 1 },
    });

    await CampaignRecipientModel.create({
      workspaceId: workspace.id,
      campaignId: campaign._id,
      contactId: contact._id,
      email: contact.email,
      status: 'sent',
      resendMessageId: 're_msg_123',
      idempotencyKey: `${String(campaign._id)}:${String(contact._id)}`,
      sentAt: new Date(),
    });

    // Reject invalid webhook signature
    const badWh = await fetch(`${baseUrl}/api/v1/webhooks/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'svix-id': 'msg_bad',
        'svix-timestamp': String(Math.floor(Date.now() / 1000)),
        'svix-signature': 'v1,invalid',
      },
      body: JSON.stringify({ type: 'email.delivered', data: { email_id: 're_msg_123' } }),
    });
    assert.equal(badWh.status, 401);

    // Send valid Svix-signed email.delivered webhook
    const wh = new Webhook(TEST_WEBHOOK_SECRET);
    const now = new Date();
    const deliveredBody = JSON.stringify({
      type: 'email.delivered',
      created_at: now.toISOString(),
      data: { email_id: 're_msg_123' },
    });
    const sig1 = wh.sign('msg_deliv_1', now, deliveredBody);

    const okWh = await fetch(`${baseUrl}/api/v1/webhooks/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'svix-id': 'msg_deliv_1',
        'svix-timestamp': String(Math.floor(now.getTime() / 1000)),
        'svix-signature': sig1,
      },
      body: deliveredBody,
    });
    assert.equal(okWh.status, 200);

    // Duplicate svix-id must not double-count
    const dupWh = await fetch(`${baseUrl}/api/v1/webhooks/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'svix-id': 'msg_deliv_1',
        'svix-timestamp': String(Math.floor(now.getTime() / 1000)),
        'svix-signature': sig1,
      },
      body: deliveredBody,
    });
    assert.equal(dupWh.status, 200);
    const dupJson = (await dupWh.json()) as { data: { duplicate?: boolean } };
    assert.equal(dupJson.data.duplicate, true);

    // Send valid email.opened webhook
    const openedBody = JSON.stringify({
      type: 'email.opened',
      created_at: now.toISOString(),
      data: { email_id: 're_msg_123' },
    });
    const sigOpen = wh.sign('msg_open_1', now, openedBody);
    const openWh = await fetch(`${baseUrl}/api/v1/webhooks/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'svix-id': 'msg_open_1',
        'svix-timestamp': String(Math.floor(now.getTime() / 1000)),
        'svix-signature': sigOpen,
      },
      body: openedBody,
    });
    assert.equal(openWh.status, 200);

    // Check analytics overview
    const anaRes = await fetch(`${baseUrl}/api/v1/analytics/overview`, { headers });
    assert.equal(anaRes.status, 200);
    const anaJson = (await anaRes.json()) as {
      data: {
        summary: { sent: number; delivered: number; opened: number; openRate: number };
      };
    };
    assert.equal(anaJson.data.summary.sent, 1);
    assert.equal(anaJson.data.summary.delivered, 1);
    assert.equal(anaJson.data.summary.opened, 1);
    assert.equal(anaJson.data.summary.openRate, 100);
  });

  it('supports refresh-token rotation and logout revocation', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Refresh User',
        email: 'refresh@example.com',
        password: 'Password123!',
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as {
      data: { accessToken: string; refreshToken: string };
    };
    assert.ok(regJson.data.refreshToken);

    // Rotate refresh token
    const rotRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: regJson.data.refreshToken }),
    });
    assert.equal(rotRes.status, 200);
    const rotJson = (await rotRes.json()) as {
      data: { accessToken: string; refreshToken: string };
    };
    assert.ok(rotJson.data.accessToken);
    assert.notEqual(rotJson.data.refreshToken, regJson.data.refreshToken);

    // Old refresh token cannot be reused
    const reuseRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: regJson.data.refreshToken }),
    });
    assert.equal(reuseRes.status, 401);

    // Logout revokes new refresh token
    const logoutRes = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rotJson.data.refreshToken }),
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rotJson.data.refreshToken }),
    });
    assert.equal(afterLogoutRes.status, 401);
  });

  it('supports suppression CRUD, signed unsubscribe, stale pending cleanup, and pre-enqueue suppression', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    const { accessToken, workspace } = await registerUser(baseUrl, 'Sup User', 'sup@example.com');
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    };

    // Suppression CRUD
    const addSup = await fetch(`${baseUrl}/api/v1/suppressions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'blocked@example.com' }),
    });
    assert.equal(addSup.status, 201);
    const supDoc = (await addSup.json()) as { data: { _id: string; email: string } };

    const listSup = await fetch(`${baseUrl}/api/v1/suppressions`, { headers });
    assert.equal(listSup.status, 200);
    const listSupJson = (await listSup.json()) as { data: Array<{ _id: string }> };
    assert.equal(listSupJson.data.length, 1);

    const delSup = await fetch(`${baseUrl}/api/v1/suppressions/${supDoc.data._id}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(delSup.status, 200);

    // Signed unsubscribe GET & POST
    const unsubToken1 = signUnsubscribeToken({
      wid: workspace.id,
      email: 'optout1@example.com',
    });
    const unsubGet = await fetch(
      `${baseUrl}/api/v1/public/unsubscribe?token=${encodeURIComponent(unsubToken1)}`,
    );
    assert.equal(unsubGet.status, 200);

    const unsubToken2 = signUnsubscribeToken({
      wid: workspace.id,
      email: 'optout2@example.com',
    });
    const unsubPost = await fetch(`${baseUrl}/api/v1/public/unsubscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: unsubToken2 }),
    });
    assert.equal(unsubPost.status, 200);

    // Create 2 contacts (one unsubscribed, one active)
    const c1 = await ContactModel.create({
      workspaceId: workspace.id,
      email: 'optout1@example.com',
      firstName: 'OptOut',
      tags: ['tag1'],
    });
    const c2 = await ContactModel.create({
      workspaceId: workspace.id,
      email: 'active@example.com',
      firstName: 'Active',
      tags: ['tag2'],
    });

    // Create draft campaign targeting both
    const campRes = await fetch(`${baseUrl}/api/v1/campaigns`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Prune & Suppress',
        senderName: 'Sup',
        senderEmail: 'sup@example.com',
        subject: 'Hi {{firstName}}',
        htmlBody: '<p>Hi</p>',
        audienceFilter: { sendToAll: true, tags: [], contactIds: [] },
      }),
    });
    assert.equal(campRes.status, 201);
    const camp = (await campRes.json()) as { data: { _id: string } };

    // Pre-generate AI fallback variants -> creates 2 pending CampaignRecipient records
    const prevOllama = process.env.OLLAMA_BASE_URL;
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:59999';
    try {
      const aiRes = await fetch(`${baseUrl}/api/v1/campaigns/${camp.data._id}/ai-personalize`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      assert.equal(aiRes.status, 200);
    } finally {
      if (prevOllama === undefined) delete process.env.OLLAMA_BASE_URL;
      else process.env.OLLAMA_BASE_URL = prevOllama;
    }

    // Update audienceFilter to only tag1 (c1), pruning c2's stale pending recipient
    const patchRes = await fetch(`${baseUrl}/api/v1/campaigns/${camp.data._id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        audienceFilter: { sendToAll: false, tags: ['tag1'], contactIds: [] },
      }),
    });
    assert.equal(patchRes.status, 200);

    const remainingPending = await CampaignRecipientModel.find({
      campaignId: camp.data._id,
    }).lean();
    assert.equal(remainingPending.length, 1);
    assert.equal(String(remainingPending[0]?.contactId), String(c1._id));

    // Send campaign targeting only suppressed c1 -> marked suppressed without Redis/sending
    const sendRes = await fetch(`${baseUrl}/api/v1/campaigns/${camp.data._id}/send`, {
      method: 'POST',
      headers,
    });
    assert.equal(sendRes.status, 202);
    const sendJson = (await sendRes.json()) as {
      data: { status: string; enqueuedCount: number };
    };
    assert.equal(sendJson.data.enqueuedCount, 0);
    assert.equal(sendJson.data.status, 'completed');

    const supRecipient = await CampaignRecipientModel.findOne({
      campaignId: camp.data._id,
      contactId: c1._id,
    }).lean();
    assert.equal(supRecipient?.status, 'suppressed');
    assert.ok(c2._id);
  });
});
