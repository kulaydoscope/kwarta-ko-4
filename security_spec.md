# KwartaKo Firestore Security Specification (Phase 0 & Phase 2)

## 1. Relationship Mapping & Master Source of Truth

KwartaKo operates a dual-root schema so sign-in-free, isolated multi-user storage works reliably across devices without weakening protection on legacy authenticated user records:

1. **Active Isolated Workspace Root**: `/workspaces/{workspaceId}` — keyed by a 67-character identifier matching `^ws_[a-f0-9]{64}$`.
   - **New workspaces** generate a cryptographically random 256-bit ID (`ws_` + 64 hex chars via `crypto.getRandomValues`). Two users who enter the same display name (for example, `"Nicole"`) receive completely separate workspace documents and subcollections, with no cross-user leakage or overwrite.
   - **Cross-device restore**: Users copy their formatted recovery key (`KK-XXXX-XXXX-...`, encoding the 64 hex digits) from Settings to attach the same workspace on another device or browser.
   - **Legacy compatibility**: Earlier workspaces created with a deterministic SHA-256 digest of `kwartako-workspace-v1:` + normalized sync name remain reachable via automatic migration from `kwartako_profile_name` on the same device or via the explicit "Earlier sync name" restore flow.
   - **Zero PII**: `WorkspaceProfile` stores only non-identifying preferences (`workspaceName`, `displayName`, optional `avatarStyle`, `authProvider`, `currencyCode`, `dateFormat`, `theme` including `'blue-dark'`, `categoriesSeeded`, `syncVersion`, `createdAt`, `updatedAt`). No email, phone, address, avatar URL, or password is stored, and there is no `/private` subcollection.
   - **Non-enumerable & non-deletable**: `allow list: if false;` and `allow delete: if false;` on `/workspaces/{workspaceId}` prevent browsing, scraping, or removing workspace roots.
   - **Honest privacy note**: Because sign-in and anonymous Firebase Auth are not enabled, authorization on `/workspaces/{workspaceId}` is capability-based on possession of the 256-bit workspace ID / recovery key. Anyone who obtains a workspace's recovery key (or guesses an earlier name-derived sync name) can read and modify that workspace's records. Users should treat their recovery key as private, and keep the app URL restricted until full per-user authentication is enabled.
   - **Subcollections** under `/workspaces/{workspaceId}/...` (each document stores immutable `userId == workspaceId`):
     - `accounts/{accountId}`
     - `categories/{categoryId}`
     - `transactions/{transactionId}`
     - `transfers/{transferId}`
     - `upcomingExpenses/{upcomingId}`
     - `budgets/{budgetId}`
     - `loans/{loanId}`
     - `loanRepayments/{repaymentId}`
     - `deliveries/{deliveryId}`
     - `auditLogs/{logId}` (append-only; `update` and `delete` denied)

2. **Preserved Legacy Root (Locked)**: `/users/{userId}` and `/users/{userId}/private/{docId}` (`docId == 'info'`) — strictly preserved behind verified Firebase Auth ownership (`request.auth != null && request.auth.token.email_verified == true && request.auth.uid == userId`) so existing authenticated records and email PII are never exposed or dropped.

## 2. Core Data Invariants

1. **Default Deny**: `match /{document=**} { allow read, write: if false; }` is the first rule block.
2. **Legacy Verified Ownership & PII Isolation**: Every read and write under `/users/{userId}` and `/users/{userId}/private/info` strictly requires `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.uid == userId`.
3. **No Blanket Workspace or User Listing**: `/users`, `/users/{userId}/private`, and `/workspaces` deny `list`. Every subcollection `list` explicitly asserts `existing().userId == <ownerId>` (and for `/workspaces`, enforces `isValidWorkspaceId(workspaceId)` and bounded `request.query.limit`).
4. **Path ID Hardening**: Workspace IDs must strictly match `^ws_[a-f0-9]{64}$` (exact length 67). All single-document subcollection IDs must match `^[a-zA-Z0-9_\-]+$` (length `1..128`).
5. **Exact Key & Type Schemas**: Every `create` checks `hasAll` and `hasOnly` (with `avatarStyle` strictly optional on `WorkspaceProfile` and bounded to `1..24` chars within the 8 allowed preset IDs), `.size()` on every string (verbatim match to `firebase-blueprint.json`), exact `int` checks on centavo amounts, and enum membership (`theme` in `['light', 'dark', 'blue-dark', 'system']` on workspaces). Every `update` invokes `isValid[Entity]` and partitions allowed mutations into named actions using `affectedKeys().hasOnly(...)`.
6. **Immutability & Server Timestamps**: `userId`, `workspaceName`, `createdAt`, `authProvider`, and `loanId` cannot change after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update (including `loanRepayments`). `categoriesSeeded` transitions one-way `false -> true`.
7. **Referential & Atomic Integrity**: Subcollection creates verify parent root existence via `existsAfter`. Non-null `accountId`, `categoryId`, and `loanId` references verify existence via `existsAfter`. Self-transfers (`fromAccountId == toAccountId`) are rejected. Marking an `upcomingExpense` paid (or importing a linked paid upcoming bill) requires transitioning/creating atomically alongside the linked expense transaction (`existsAfter` / `getAfter`), and reopening requires the linked transaction to be deleted in the same batch (`!existsAfter`).
8. **JSON Backup Import & Workspace Reset**: Backup imports are strictly validated (`<= 5 MB`, known schema arrays, duplicate IDs skipped, binary/stale attachment refs stripped, income `paymentStatus` coerced to `'paid'`, loan notes capped at 500 chars) and written in FK-ordered batches scoped strictly to the active `workspaceId`. Workspace reset deletes only documents inside the active `workspaceId` (preserving default categories / re-seeding without mutating `categoriesSeeded`), bumps `syncVersion`, and records an append-only `reset_workspace` audit log.
9. **No Binary Blobs in Firestore**: Attachment fields carry only small metadata (`id`, `fileName`, `mimeType`, `sizeBytes <= 5242880`, `createdAt`), never base64 image or PDF payloads.
10. **Non-Deletable Roots & Append-Only Audit Trail**: `/workspaces/{workspaceId}` and `/users/{userId}` deny `delete`. `auditLogs` can be read and created, never updated or deleted.

## 3. The "Dirty Dozen" Adversarial Payloads (All Must Be Denied)

1. **Workspace Enumeration**: Caller executes `list` on `/workspaces`. Denied by `allow list: if false;`.
2. **Invalid / Raw-Name Workspace ID**: Caller reads or writes `/workspaces/divine` or `/workspaces/../evil`. Denied by `isValidWorkspaceId` (`^ws_[a-f0-9]{64}$`, length 67).
3. **Cross-Workspace Spoofing on Create**: Caller writes `/workspaces/ws_<A>/accounts/acc1` with `userId: "ws_<B>"`. Denied by `data.userId == ownerId`.
4. **Unauthenticated Legacy PII Read**: Unauthenticated caller (or user `uidA`) calls `get` on `/users/uidB/private/info`. Denied by `isOwner(userId)` (`email_verified == true && request.auth.uid == userId`).
5. **Unbounded Workspace List Query**: Caller queries `/workspaces/ws_<A>/transactions` without `limit(...)` or with `limit(50000)`. Denied by `request.query.limit <= 2000`.
6. **Shadow Field Injection / Immutable Rename / Invalid Avatar**: Caller creates `/workspaces/ws_<A>` with `isAdmin: true`, `email: "a@b.com"`, or `avatarStyle: "https://evil"`, or updates `workspaceName` on an existing workspace. Denied by `hasOnly(...)`, `avatarStyle` enum allowlist, and `incoming().workspaceName == existing().workspaceName`.
7. **Path ID Poisoning**: Caller creates `/workspaces/ws_<A>/accounts/` with a 200-character ID or `../evil`. Denied by `isValidId(accountId)`.
8. **Backdated Timestamp Forge**: Caller creates a transaction with `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`. Denied by `incoming().createdAt == request.time`.
9. **Floating-Point Centavo Drift / Negative Amount**: Caller creates a transaction with `amountCentavos: 12.5` or `amountCentavos: -100`. Denied by `is int && >= 1`.
10. **Self-Transfer Abuse**: Caller creates a transfer with `fromAccountId: "acc1"` and `toAccountId: "acc1"`. Denied by `data.fromAccountId != data.toAccountId`.
11. **Non-Atomic Upcoming Bill Mark-Paid / Edit Paid Bill**: Caller updates an `upcomingExpense` to `status: "paid"` without creating `paidTransactionId` in the same batch, or edits `amountCentavos` on a paid bill. Denied by `wsTxExistsAfter` / `wsLinkedPaidTxMatches` and `existing().status == 'upcoming'`.
12. **Audit Log Tampering, Root Deletion & Value Poisoning**: Caller calls `update`/`delete` on `auditLogs`, calls `delete` on `/workspaces/ws_<A>`, or writes a 2,000-char `notes` string on an account update. Denied by `allow update, delete: if false;`, `allow delete: if false;`, and `data.notes.size() <= 500`.
