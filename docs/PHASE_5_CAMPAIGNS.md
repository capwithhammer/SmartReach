# SmartReach — Phase 5: Campaign Creation & Email Editor

> **Phase:** 5 of 12  
> **Status:** Completed  
> **Prerequisites:** [Phase 1 Architecture](PHASE_1_ARCHITECTURE.md), [Phase 4 Contacts](PHASE_4_CONTACTS.md)

---

## 1. Personalization Engine

Implemented in [personalization.ts](file:///e:/SmartReach/apps/api/src/utils/personalization.ts):
- Supports `{{firstName}}`, `{{lastName}}`, `{{email}}`, `{{custom.<key>}}`, and fallback syntax (`{{firstName | "there"}}`).
- Escapes interpolated values for HTML bodies (`escapeHtmlValues: true`) to prevent XSS while leaving plain-text and email subjects unescaped.

---

## 2. Reusable Templates API

Implemented in [templates.routes.ts](file:///e:/SmartReach/apps/api/src/routes/templates.routes.ts), protected by `requireAuth` and scoped by `workspaceId`:
- `GET /api/v1/templates`: Lists workspace templates sorted by `createdAt` descending.
- `GET /api/v1/templates/:id`: Fetches a single workspace template.
- `POST /api/v1/templates`: Creates a reusable template (`name`, `subject`, `htmlBody`, optional `textBody`).
- `PATCH /api/v1/templates/:id`: Updates a workspace template.
- `DELETE /api/v1/templates/:id`: Deletes a workspace template.
- `POST /api/v1/templates/preview`: Renders subject/HTML/text with sample or provided contact variables.

---

## 3. Campaign CRUD & Recipient Selection APIs

Updated [campaign.model.ts](file:///e:/SmartReach/apps/api/src/models/campaign.model.ts) (adding optional `senderName`, `senderEmail`, `replyToEmail`, `audienceFilter.contactIds`, and making `templateId` optional) and implemented [campaigns.routes.ts](file:///e:/SmartReach/apps/api/src/routes/campaigns.routes.ts):
- `GET /api/v1/campaigns`: Paginated campaign list scoped by `workspaceId` with optional `status` filter.
- `GET /api/v1/campaigns/:id`: Fetches a single workspace campaign.
- `POST /api/v1/campaigns`: Validates campaign name, sender identity (`senderName`, `senderEmail`, optional `replyToEmail`), subject/body, optional `templateId` ownership, and `audienceFilter` (`sendToAll`, `tags`, or `contactIds` verified against `workspaceId`). Computes initial `stats.total` matching contacts.
- `PATCH /api/v1/campaigns/:id`: Updates `draft` campaigns (rejects non-drafts with `400 CAMPAIGN_NOT_DRAFT`) and recalculates `stats.total` when `audienceFilter` changes.
- `DELETE /api/v1/campaigns/:id`: Deletes a workspace campaign.
- `POST /api/v1/campaigns/:id/preview`: Renders personalized subject/HTML/text using a specified workspace `contactId` or sample data.

---

## 4. Templates & Campaigns UI

Added [TemplatesPanel.tsx](file:///e:/SmartReach/apps/web/src/components/TemplatesPanel.tsx) and [CampaignsPanel.tsx](file:///e:/SmartReach/apps/web/src/components/CampaignsPanel.tsx), wired into [App.tsx](file:///e:/SmartReach/apps/web/src/App.tsx) via `Contacts | Templates | Campaigns` navigation tabs:
- **Templates:** Create/edit/delete templates, click-to-insert variable chips, and sandboxed `<iframe>` live personalization preview.
- **Campaigns:** Create/edit/delete draft campaigns, configure sender details, optionally load content from a saved template, select recipients (All Contacts, Filter by Tags, or Select Specific Contacts), and preview rendered output.

---

## 5. Tests & Verification Results

Added [campaigns.test.ts](file:///e:/SmartReach/apps/api/tests/campaigns.test.ts) covering personalization rendering/HTML escaping, template CRUD & workspace isolation, campaign validation, cross-tenant `contactIds` rejection, tag-filtered recipient counts, and campaign preview.

| Command | Result | Details |
| :--- | :--- | :--- |
| `npm run build` | **Passed** | Built `shared`, `api`, `worker`, and `web` |
| `npm run typecheck` | **Passed** | Zero TypeScript errors across all workspaces |
| `npm run lint` | **Passed** | Zero ESLint errors |
| `npm run format:check` | **Passed** | All matched files pass Prettier |
| `npm test --workspace=@smartreach/api` | **Passed** | `14` tests across `4` suites (`14` passed, `0` failed, `0` skipped) |

---

## 6. Phase 5 Scope Confirmation

- No email sending, scheduling, background job dispatching, or analytics were implemented.
- Ready to proceed to **Phase 6** when instructed.

