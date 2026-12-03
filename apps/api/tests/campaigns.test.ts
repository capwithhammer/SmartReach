import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app';
import {
  CampaignModel,
  ContactModel,
  TemplateModel,
  UserModel,
  WorkspaceModel,
} from '../src/models';
import { renderTemplateString } from '../src/utils/personalization';

const TEST_MONGO_URI =
  process.env.MONGODB_URI_PHASE5_TEST ?? 'mongodb://127.0.0.1:27017/smartreach_phase5_test';

async function registerUser(baseUrl: string, name: string, email: string) {
  const res = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password: 'Password123!' }),
  });
  assert.equal(res.status, 201);
  const json = (await res.json()) as { data: { accessToken: string } };
  return json.data.accessToken;
}

describe('Personalization, Templates & Campaign CRUD', () => {
  let server: Server;
  let baseUrl: string;
  let mongoAvailable = false;

  before(async () => {
    try {
      await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
      mongoAvailable = true;
    } catch (err) {
      console.warn(
        '[campaigns.test] MongoDB unavailable:',
        err instanceof Error ? err.message : String(err),
      );
      mongoAvailable = false;
      return;
    }

    await Promise.all([
      UserModel.syncIndexes(),
      WorkspaceModel.syncIndexes(),
      ContactModel.syncIndexes(),
      TemplateModel.syncIndexes(),
      CampaignModel.syncIndexes(),
    ]);

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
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
      TemplateModel.deleteMany({}),
      CampaignModel.deleteMany({}),
    ]);
  });

  it('renders personalization variables with fallbacks and HTML escaping', () => {
    const contact = {
      email: 'jane@acme.io',
      firstName: '<Jane>',
      customFields: { company: 'Acme & Co' },
    };

    const subject = renderTemplateString(
      'Hello {{firstName}} {{lastName | "Friend"}} from {{custom.company}}',
      contact,
      { escapeHtmlValues: false },
    );
    assert.equal(subject, 'Hello <Jane> Friend from Acme & Co');

    const html = renderTemplateString('<p>Hi {{firstName}} ({{email}})</p>', contact, {
      escapeHtmlValues: true,
    });
    assert.equal(html, '<p>Hi &lt;Jane&gt; (jane@acme.io)</p>');
  });

  it('supports template CRUD and enforces workspace isolation', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    const tokenA = await registerUser(baseUrl, 'User A', 'ta@example.com');
    const tokenB = await registerUser(baseUrl, 'User B', 'tb@example.com');

    const createRes = await fetch(`${baseUrl}/api/v1/templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        name: 'Intro',
        subject: 'Hi {{firstName}}',
        htmlBody: '<p>Hello {{firstName}}</p>',
      }),
    });
    assert.equal(createRes.status, 201);
    const tpl = (await createRes.json()) as { data: { _id: string } };

    // User B cannot access or delete User A's template
    const getB = await fetch(`${baseUrl}/api/v1/templates/${tpl.data._id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getB.status, 404);

    const delB = await fetch(`${baseUrl}/api/v1/templates/${tpl.data._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(delB.status, 404);

    // User A can update and delete
    const patchA = await fetch(`${baseUrl}/api/v1/templates/${tpl.data._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ name: 'Intro v2' }),
    });
    assert.equal(patchA.status, 200);

    const delA = await fetch(`${baseUrl}/api/v1/templates/${tpl.data._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delA.status, 200);
  });

  it('validates campaign creation, recipient selection, isolation, and preview', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    const tokenA = await registerUser(baseUrl, 'Sender A', 'sa@example.com');
    const tokenB = await registerUser(baseUrl, 'Sender B', 'sb@example.com');

    const headersA = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` };

    // Create 2 contacts for User A (1 with tag 'vip') and 1 contact for User B
    const c1Res = await fetch(`${baseUrl}/api/v1/contacts`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({ email: 'vip@target.com', firstName: 'Vip', tags: ['vip'] }),
    });
    const c1 = (await c1Res.json()) as { data: { _id: string } };

    await fetch(`${baseUrl}/api/v1/contacts`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({ email: 'other@target.com', firstName: 'Other', tags: ['general'] }),
    });

    const cBRes = await fetch(`${baseUrl}/api/v1/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ email: 'tenantb@target.com', firstName: 'TenantB' }),
    });
    const cB = (await cBRes.json()) as { data: { _id: string } };

    // Missing audience selection fails validation
    const invalidCampRes = await fetch(`${baseUrl}/api/v1/campaigns`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({
        name: 'Bad Campaign',
        senderName: 'Sender A',
        senderEmail: 'sa@example.com',
        subject: 'Hi',
        htmlBody: '<p>Hi</p>',
        audienceFilter: { sendToAll: false, tags: [], contactIds: [] },
      }),
    });
    assert.equal(invalidCampRes.status, 400);

    // Selecting another workspace's contactId fails
    const crossTenantRes = await fetch(`${baseUrl}/api/v1/campaigns`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({
        name: 'Cross Tenant',
        senderName: 'Sender A',
        senderEmail: 'sa@example.com',
        subject: 'Hi',
        htmlBody: '<p>Hi</p>',
        audienceFilter: { sendToAll: false, tags: [], contactIds: [cB.data._id] },
      }),
    });
    assert.equal(crossTenantRes.status, 400);

    // Tag-filtered campaign resolves only 1 matching contact
    const createCampRes = await fetch(`${baseUrl}/api/v1/campaigns`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({
        name: 'VIP Launch',
        senderName: 'Sender A',
        senderEmail: 'sa@example.com',
        subject: 'Welcome {{firstName}}',
        htmlBody: '<p>Hello {{firstName}} ({{email}})</p>',
        audienceFilter: { sendToAll: false, tags: ['vip'], contactIds: [] },
      }),
    });
    assert.equal(createCampRes.status, 201);
    const camp = (await createCampRes.json()) as {
      data: { _id: string; stats: { total: number }; status: string };
    };
    assert.equal(camp.data.status, 'draft');
    assert.equal(camp.data.stats.total, 1);

    // Preview with workspace contact
    const previewRes = await fetch(`${baseUrl}/api/v1/campaigns/${camp.data._id}/preview`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({ contactId: c1.data._id }),
    });
    assert.equal(previewRes.status, 200);
    const previewJson = (await previewRes.json()) as {
      data: { subject: string; htmlBody: string };
    };
    assert.equal(previewJson.data.subject, 'Welcome Vip');
    assert.equal(previewJson.data.htmlBody, '<p>Hello Vip (vip@target.com)</p>');

    // User B cannot access User A's campaign
    const getB = await fetch(`${baseUrl}/api/v1/campaigns/${camp.data._id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getB.status, 404);
  });
});
