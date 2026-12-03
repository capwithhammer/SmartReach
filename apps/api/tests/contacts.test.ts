import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app';
import { ContactModel, UserModel, WorkspaceModel } from '../src/models';

const TEST_MONGO_URI =
  process.env.MONGODB_URI_PHASE4_TEST ?? 'mongodb://127.0.0.1:27017/smartreach_phase4_test';

async function registerUser(baseUrl: string, name: string, email: string) {
  const res = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password: 'Password123!' }),
  });
  const json = (await res.json()) as {
    success: boolean;
    data: { accessToken: string; workspace: { id: string } };
  };
  assert.equal(res.status, 201);
  return json.data;
}

describe('Contacts CRUD, Workspace Isolation & CSV Import', () => {
  let server: Server;
  let baseUrl: string;
  let mongoAvailable = false;

  before(async () => {
    try {
      await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
      mongoAvailable = true;
    } catch (err) {
      console.warn(
        '[contacts.test] MongoDB unavailable:',
        err instanceof Error ? err.message : String(err),
      );
      mongoAvailable = false;
      return;
    }

    await Promise.all([
      UserModel.syncIndexes(),
      WorkspaceModel.syncIndexes(),
      ContactModel.syncIndexes(),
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
    ]);
  });

  it('rejects unauthenticated requests to /contacts', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    const res = await fetch(`${baseUrl}/api/v1/contacts`);
    assert.equal(res.status, 401);
  });

  it('supports CRUD, email normalization, search, tag filter, and pagination', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    const { accessToken } = await registerUser(baseUrl, 'Alice', 'alice@example.com');
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    };

    const createRes = await fetch(`${baseUrl}/api/v1/contacts`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: '  JOHN.DOE@Example.COM ',
        firstName: 'John',
        lastName: 'Doe',
        tags: ['SaaS', 'Leads'],
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      data: { _id: string; email: string; tags: string[] };
    };
    assert.equal(created.data.email, 'john.doe@example.com');
    assert.deepEqual(created.data.tags, ['saas', 'leads']);

    // Duplicate in same workspace returns 409
    const dupRes = await fetch(`${baseUrl}/api/v1/contacts`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'john.doe@example.com' }),
    });
    assert.equal(dupRes.status, 409);

    // Search + tag filter + pagination
    const listRes = await fetch(`${baseUrl}/api/v1/contacts?q=john&tag=saas&page=1&limit=10`, {
      headers,
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as {
      data: Array<{ _id: string }>;
      meta: { total: number; page: number };
    };
    assert.equal(listJson.meta.total, 1);
    assert.equal(listJson.data[0]?._id, created.data._id);

    // Update
    const patchRes = await fetch(`${baseUrl}/api/v1/contacts/${created.data._id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ firstName: 'Johnny', tags: ['vip'] }),
    });
    assert.equal(patchRes.status, 200);
    const patchJson = (await patchRes.json()) as {
      data: { firstName: string; tags: string[] };
    };
    assert.equal(patchJson.data.firstName, 'Johnny');
    assert.deepEqual(patchJson.data.tags, ['vip']);

    // Delete
    const delRes = await fetch(`${baseUrl}/api/v1/contacts/${created.data._id}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(delRes.status, 200);
  });

  it('enforces strict workspace isolation across tenants', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    const userA = await registerUser(baseUrl, 'User A', 'a@example.com');
    const userB = await registerUser(baseUrl, 'User B', 'b@example.com');

    // User A creates a contact
    const createA = await fetch(`${baseUrl}/api/v1/contacts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userA.accessToken}`,
      },
      body: JSON.stringify({ email: 'shared@target.com', firstName: 'Target' }),
    });
    assert.equal(createA.status, 201);
    const contactA = (await createA.json()) as { data: { _id: string } };

    // User B cannot see User A's contact
    const listB = await fetch(`${baseUrl}/api/v1/contacts`, {
      headers: { Authorization: `Bearer ${userB.accessToken}` },
    });
    const listBJson = (await listB.json()) as { data: unknown[]; meta: { total: number } };
    assert.equal(listBJson.meta.total, 0);

    // User B cannot update or delete User A's contact
    const patchB = await fetch(`${baseUrl}/api/v1/contacts/${contactA.data._id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userB.accessToken}`,
      },
      body: JSON.stringify({ firstName: 'Hacked' }),
    });
    assert.equal(patchB.status, 404);

    const delB = await fetch(`${baseUrl}/api/v1/contacts/${contactA.data._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userB.accessToken}` },
    });
    assert.equal(delB.status, 404);

    // User B CAN create the same email in their own workspace
    const createB = await fetch(`${baseUrl}/api/v1/contacts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userB.accessToken}`,
      },
      body: JSON.stringify({ email: 'shared@target.com' }),
    });
    assert.equal(createB.status, 201);
  });

  it('validates CSV rows and handles skip vs upsert duplicate modes', async (t) => {
    if (!mongoAvailable) return t.skip('MongoDB not available');

    const { accessToken } = await registerUser(baseUrl, 'Importer', 'imp@example.com');
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    };

    const csv = [
      'email,firstName,lastName,tags,company',
      'valid1@example.com,Jane,Doe,"founder;saas",Acme',
      'VALID1@EXAMPLE.COM,Jane,Duplicate,dup,Acme',
      'not-an-email,Bad,Row,test,None',
      'valid2@example.com,Bob,Smith,leads,Beta',
    ].join('\n');

    // First import: skip mode
    const skipRes = await fetch(`${baseUrl}/api/v1/contacts/import`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ csv, mode: 'skip' }),
    });
    assert.equal(skipRes.status, 200);
    const skipJson = (await skipRes.json()) as {
      data: {
        created: number;
        updated: number;
        skippedDuplicates: number;
        invalidCount: number;
      };
    };
    assert.equal(skipJson.data.created, 2);
    assert.equal(skipJson.data.updated, 0);
    assert.equal(skipJson.data.skippedDuplicates, 1);
    assert.equal(skipJson.data.invalidCount, 1);

    // Second import: upsert mode updates valid1 and creates valid3
    const csvUpsert = [
      'email,firstName,tags',
      'valid1@example.com,JaneUpdated,updated',
      'valid3@example.com,Carol,new',
    ].join('\n');

    const upsertRes = await fetch(`${baseUrl}/api/v1/contacts/import`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ csv: csvUpsert, mode: 'upsert' }),
    });
    assert.equal(upsertRes.status, 200);
    const upsertJson = (await upsertRes.json()) as {
      data: { created: number; updated: number };
    };
    assert.equal(upsertJson.data.created, 1);
    assert.equal(upsertJson.data.updated, 1);
  });
});
