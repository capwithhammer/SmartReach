# SmartReach — Phase 3: Database Models & Core Security Utilities

> **Phase:** 3 of 12  
> **Status:** Completed  
> **Prerequisites:** [Phase 1 Architecture](PHASE_1_ARCHITECTURE.md), [Phase 2 Setup](PHASE_2_SETUP.md)

---

## 1. Environment Validation Updates

Updated [env.ts](file:///e:/SmartReach/apps/api/src/config/env.ts) using Zod to validate Phase 3 security configuration:
- `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET` (minimum 16 characters; production mode rejects dev fallbacks)
- `UNSUBSCRIBE_SECRET` (minimum 16 characters)
- `ENCRYPTION_KEYS` & `ACTIVE_ENCRYPTION_KEY_VERSION` parsed via `parseEncryptionKeyring()` (enforces `<version>:<64-hex-chars>` 256-bit keys and verifies the active version exists in the keyring; production mode rejects dev fallback keys)
- `RESEND_WEBHOOK_SECRET` (optional until Phase 10 webhook verification)

---

## 2. Mongoose Models & Indexes

All 9 models live in `apps/api/src/models/` and are exported via [index.ts](file:///e:/SmartReach/apps/api/src/models/index.ts):

| Model | File | Key Indexes |
| :--- | :--- | :--- |
| **`UserModel`** | [user.model.ts](file:///e:/SmartReach/apps/api/src/models/user.model.ts) | `{ email: 1 }` (unique) |
| **`WorkspaceModel`** | [workspace.model.ts](file:///e:/SmartReach/apps/api/src/models/workspace.model.ts) | `{ ownerId: 1 }` |
| **`ContactModel`** | [contact.model.ts](file:///e:/SmartReach/apps/api/src/models/contact.model.ts) | `{ workspaceId: 1, email: 1 }` (unique), `{ workspaceId: 1, tags: 1 }` |
| **`TemplateModel`** | [template.model.ts](file:///e:/SmartReach/apps/api/src/models/template.model.ts) | `{ workspaceId: 1, createdAt: -1 }` |
| **`CampaignModel`** | [campaign.model.ts](file:///e:/SmartReach/apps/api/src/models/campaign.model.ts) | `{ workspaceId: 1, status: 1, createdAt: -1 }` |
| **`CampaignRecipientModel`** | [campaignRecipient.model.ts](file:///e:/SmartReach/apps/api/src/models/campaignRecipient.model.ts) | `{ campaignId: 1, contactId: 1 }` (unique), `{ campaignId: 1, status: 1 }`, `{ resendMessageId: 1 }` (sparse) |
| **`SuppressionModel`** | [suppression.model.ts](file:///e:/SmartReach/apps/api/src/models/suppression.model.ts) | `{ workspaceId: 1, email: 1 }` (unique) |
| **`EmailEventModel`** | [emailEvent.model.ts](file:///e:/SmartReach/apps/api/src/models/emailEvent.model.ts) | `{ svixId: 1 }` (unique), `{ workspaceId: 1, campaignId: 1, occurredAt: -1 }` |
| **`RefreshTokenModel`** | [refreshToken.model.ts](file:///e:/SmartReach/apps/api/src/models/refreshToken.model.ts) | `{ userId: 1 }`, `{ tokenHash: 1 }` (unique), `{ expiresAt: 1 }` (TTL `expireAfterSeconds: 0`) |

---

## 3. Core Security Utilities

Implemented in `apps/api/src/security/` and exported via [index.ts](file:///e:/SmartReach/apps/api/src/security/index.ts):

- **Password Hashing ([password.ts](file:///e:/SmartReach/apps/api/src/security/password.ts)):** `hashPassword` and `verifyPassword` using `bcryptjs` (cost factor `12`).
- **AES-256-GCM Secret Encryption ([encryption.ts](file:///e:/SmartReach/apps/api/src/security/encryption.ts)):** `encryptSecret` and `decryptSecret` using versioned keyring format `<version>:<ivHex>:<authTagHex>:<ciphertextHex>` for zero-downtime key rotation of workspace Resend API keys.
- **JWT Utilities ([jwt.ts](file:///e:/SmartReach/apps/api/src/security/jwt.ts)):** `signAccessToken` (`15m`), `verifyAccessToken`, `signRefreshToken` (`7d`), and `verifyRefreshToken` using `jsonwebtoken`.
- **Token Utilities ([tokens.ts](file:///e:/SmartReach/apps/api/src/security/tokens.ts)):** `generateRandomToken` (`crypto.randomBytes`) and `hashToken` (SHA-256).

---

## 4. Tests & Verification Results

Added tests using Node.js built-in `node:test` and `node:assert/strict` executed via `tsx --test`:
- [security.test.ts](file:///e:/SmartReach/apps/api/tests/security.test.ts): Covers bcrypt hashing/verification, AES-256-GCM encryption/decryption and tampered-ciphertext rejection, JWT access/refresh signing/verification, and random token/SHA-256 hashing.
- [models.test.ts](file:///e:/SmartReach/apps/api/tests/models.test.ts): Covers schema validation/enums, compound/unique/TTL index definitions, and live `syncIndexes()` against MongoDB.

### Command Results

| Command | Result | Details |
| :--- | :--- | :--- |
| `npm run build` | **Passed** | Built `shared`, `api`, `worker`, and `web` |
| `npm run typecheck` | **Passed** | Zero TypeScript errors across all workspaces |
| `npm run lint` | **Passed** | Zero ESLint errors |
| `npm run format:check` | **Passed** | All matched files pass Prettier |
| `npm test --workspace=@smartreach/api` | **Passed** | `7` tests across `2` suites (`7` passed, `0` failed, `0` skipped, including live MongoDB `syncIndexes()`) |

---

## 5. Phase 3 Scope Confirmation

- No authentication routes, frontend features, email sending, or campaign processing were implemented.
- No plaintext passwords or API keys are persisted.
- Ready to proceed to **Phase 4 (Authentication & Workspace Isolation)** when instructed.

