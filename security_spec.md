# KwartaKo Firestore Security Specification (Phase 0 & Phase 2)

## 1. Relationship Mapping & Master Source of Truth

KwartaKo is a strictly single-owner personal finance and manual delivery tracker with no shared workspaces and no admin panel.

- **Master Root**: `/users/{userId}` — keyed strictly by `request.auth.uid`. Contains only non-PII profile/preferences (display name, nullable HTTPS photo URL, currency, date format, theme, seeding/migration flags, sync version, timestamps).
- **Split PII Document**: `/users/{userId}/private/{docId}` (`docId == 'info'`) — stores the verified user `email` address, readable and writable only by the verified owner.
- **Owned Ledger Subcollections** (all under `/users/{userId}/...`, every document carries an immutable `userId` matching `{userId}` and `request.auth.uid`):
  - `accounts/{accountId}`
  - `categories/{categoryId}`
  - `transactions/{transactionId}` — optional references to `accountId`, `categoryId`, `upcomingExpenseId`, and nullable `attachment` metadata map (no raw binary bytes).
  - `transfers/{transferId}` — required distinct `fromAccountId != toAccountId` referencing existing owned accounts.
  - `upcomingExpenses/{upcomingId}` — optional references to `accountId`, `categoryId`; `markPaid` atomically links `paidTransactionId` and `paidAt`.
  - `budgets/{budgetId}` — required `categoryId` referencing an existing owned category.
  - `loans/{loanId}` — borrowed or lent principal tracked separately from transactions.
  - `loanRepayments/{repaymentId}` — required `loanId` referencing an existing owned loan; optional `accountId`.
  - `deliveries/{deliveryId}` — manual Shopee or TikTok Shop tracking entries with nullable `attachment` metadata map.
  - `auditLogs/{logId}` — append-only activity log (`update` and `delete` denied).

## 2. Core Data Invariants

1. **Verified Ownership**: Every read and write requires `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.uid == userId`. Unverified or unauthenticated callers are denied.
2. **Default Deny**: `match /{document=**} { allow read, write: if false; }` is the first rule block.
3. **No Blanket Listing**: `users` and `private` deny `list`. Every subcollection `list` explicitly asserts `resource.data.userId == request.auth.uid`.
4. **Path ID Hardening**: All single-document operations (`get`, `create`, `update`, `delete`) validate path IDs with `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
5. **Exact Key & Type Schemas**: Every `create` checks `hasAll` and `hasOnly` plus `.size()` on every string, exact `int` checks on centavo amounts, and enum membership. Every `update` invokes `isValid[Entity]` and partitions allowed mutations into named actions using `affectedKeys().hasOnly(...)`.
6. **Immutability & Server Timestamps**: `userId`, `createdAt`, `authProvider`, and `loanId` cannot change after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
7. **Referential & Atomic Integrity**: Subcollection creates verify parent `/users/{userId}` via `existsAfter`. Non-null `accountId`, `categoryId`, and `loanId` references verify existence via `existsAfter`. Self-transfers (`fromAccountId == toAccountId`) are rejected. Marking an `upcomingExpense` paid requires transitioning `upcoming -> paid` atomically alongside the new transaction (`existsAfter`), and reopening requires the linked transaction to be deleted in the same batch (`!existsAfter`).
8. **No Binary Blobs in Firestore**: Attachment fields carry only metadata (`id`, `fileName`, `mimeType`, `sizeBytes <= 5242880`, `createdAt`), never base64 image or PDF payloads.
9. **Append-Only Audit Trail**: `auditLogs` can be read by the owner and created by the owner, never updated or deleted.

## 3. The "Dirty Dozen" Adversarial Payloads (All Must Be Denied)

1. **Identity Spoofing on Create**: User `uidA` creates `/users/uidA/accounts/acc1` with `userId: "uidB"`. Denied by `data.userId == userId` and `isVerifiedOwner(userId)`.
2. **Cross-User Read (PII Leak)**: User `uidA` calls `get` on `/users/uidB/private/info`. Denied by `request.auth.uid == userId`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` creates `/users/uidA`. Denied by `request.auth.token.email_verified == true`.
4. **Shadow Field Injection (Ghost Role)**: User `uidA` creates `/users/uidA` including `isAdmin: true`. Denied by `data.keys().hasOnly(...)`.
5. **Path ID Poisoning**: User `uidA` creates `/users/uidA/accounts/` with a 200-character ID or `../evil`. Denied by `isValidId(accountId)`.
6. **Backdated Timestamp Forge**: User `uidA` creates a transaction with `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`. Denied by `incoming().createdAt == request.time`.
7. **Floating-Point Centavo Drift / Negative Amount**: User `uidA` creates a transaction with `amountCentavos: 12.5` or `amountCentavos: -100`. Denied by `is int && >= 1`.
8. **Self-Transfer Abuse**: User `uidA` creates a transfer with `fromAccountId: "acc1"` and `toAccountId: "acc1"`. Denied by `data.fromAccountId != data.toAccountId`.
9. **Orphaned Transaction Account Reference**: User `uidA` creates a transaction with `accountId: "nonexistent-acc"`. Denied by `existsAfter(.../accounts/nonexistent-acc)`.
10. **Non-Atomic Upcoming Bill Mark-Paid**: User `uidA` updates an `upcomingExpense` to `status: "paid"` with `paidTransactionId: "tx-missing"` without creating `tx-missing` in the same batch. Denied by `existsAfter(.../transactions/tx-missing)`.
11. **Double-Pay / Edit Paid Upcoming Bill**: User `uidA` edits `amountCentavos` on an `upcomingExpense` whose `status` is already `"paid"`. Denied because `edit` requires `existing().status == 'upcoming'` and `markPaid` requires `existing().status == 'upcoming'`.
12. **Audit Log Tampering & Value Poisoning**: User `uidA` attempts to `update` or `delete` `/users/uidA/auditLogs/log1`, or sends a 2,000-char `notes` string on an account update. Denied by `allow update, delete: if false;` on `auditLogs` and `data.notes.size() <= 500` in `isValidAccount`.
