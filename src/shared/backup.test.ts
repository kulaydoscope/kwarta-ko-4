import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_BACKUP_BYTES, parseAndValidateBackup } from './backup';
import { LIMITS } from './validation';

test('parseAndValidateBackup rejects empty, oversized, invalid JSON, non-object, and unknown payloads', () => {
  assert.throws(() => parseAndValidateBackup(''), /empty/i);
  assert.throws(() => parseAndValidateBackup('x'.repeat(MAX_BACKUP_BYTES + 1)), /5 MB/i);
  assert.throws(() => parseAndValidateBackup('{not json'), /not valid JSON/i);
  assert.throws(() => parseAndValidateBackup('[]'), /JSON object/i);
  assert.throws(() => parseAndValidateBackup('"hello"'), /JSON object/i);
  assert.throws(() => parseAndValidateBackup(JSON.stringify({ hello: 'world' })), /does not look like/i);
});

test('parseAndValidateBackup parses valid v2 backup and enforces rules invariants', () => {
  const payload = {
    schemaVersion: 2,
    exportedAt: '2026-12-17T10:00:00.000Z',
    accounts: [
      {
        id: 'acc-1',
        name: '  GCash  ',
        accountType: 'ewallet',
        institution: 'GCash',
        openingBalanceCentavos: 200000,
        color: '#006CE6',
        notes: 'Primary',
        isArchived: false,
      },
      // Duplicate ID must be skipped
      {
        id: 'acc-1',
        name: 'Duplicate',
        accountType: 'ewallet',
        institution: 'GCash',
        openingBalanceCentavos: 100,
        color: '#006CE6',
        notes: '',
        isArchived: false,
      },
      // Invalid ID must be skipped
      {
        id: '../evil',
        name: 'Evil',
        accountType: 'cash',
        institution: 'Custom',
        openingBalanceCentavos: 0,
        color: '#111318',
        notes: '',
        isArchived: false,
      },
    ],
    transactions: [
      {
        id: 'tx-1',
        kind: 'income',
        amountCentavos: 500000,
        title: 'Salary',
        categoryId: null,
        accountId: 'acc-1',
        transactionDate: '2026-12-15',
        // Income must always be coerced to 'paid'
        paymentStatus: 'unpaid',
        notes: '',
        attachmentId: 'stale-att',
        attachment: { id: 'stale-att', fileName: 'slip.png', mimeType: 'image/png', sizeBytes: 123, createdAt: '2026-12-15' },
        upcomingExpenseId: null,
      },
      // Invalid date skipped
      {
        id: 'tx-bad-date',
        kind: 'expense',
        amountCentavos: 1000,
        title: 'Coffee',
        categoryId: null,
        accountId: 'acc-1',
        transactionDate: '12/15/2026',
        paymentStatus: 'paid',
        notes: '',
      },
      // Zero / negative amount skipped
      {
        id: 'tx-bad-amt',
        kind: 'expense',
        amountCentavos: 0,
        title: 'Freebie',
        categoryId: null,
        accountId: 'acc-1',
        transactionDate: '2026-12-15',
        paymentStatus: 'paid',
        notes: '',
      },
    ],
    transfers: [
      {
        id: 'tr-self',
        fromAccountId: 'acc-1',
        toAccountId: 'acc-1',
        amountCentavos: 5000,
        transferDate: '2026-12-16',
        notes: '',
      },
    ],
    upcomingExpenses: [
      {
        id: 'up-1',
        description: 'Internet',
        amountCentavos: 169900,
        categoryId: null,
        accountId: 'acc-1',
        dueDate: '2026-12-28',
        // Marked paid without paidTransactionId -> normalized back to upcoming
        status: 'paid',
        paidTransactionId: null,
        notes: '',
      },
    ],
    loans: [
      {
        id: 'loan-1',
        direction: 'lent',
        counterparty: 'Alex',
        principalCentavos: 100000,
        startDate: '2026-12-01',
        dueDate: null,
        status: 'active',
        notes: 'n'.repeat(800),
      },
    ],
    deliveries: [
      {
        id: 'del-1',
        platform: 'Shopee',
        productName: 'USB-C Cable',
        orderRef: 'SP123',
        orderDate: '2026-12-14',
        expectedArrivalDate: '2026-12-19',
        actualArrivalDate: null,
        amountCentavos: 19900,
        status: 'shipped',
        notes: '',
        attachmentId: 'old-receipt',
        attachment: { id: 'old-receipt', fileName: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 400, createdAt: '2026-12-14' },
      },
    ],
  };

  const result = parseAndValidateBackup(JSON.stringify(payload));
  assert.equal(result.schemaVersion, 2);
  assert.equal(result.exportedAt, '2026-12-17T10:00:00.000Z');
  assert.equal(result.accounts.length, 1);
  assert.equal(result.accounts[0].name, 'GCash');

  assert.equal(result.transactions.length, 1);
  assert.equal(result.transactions[0].paymentStatus, 'paid');
  assert.equal(result.transactions[0].attachmentId, null);
  assert.equal(result.transactions[0].attachment, null);

  assert.equal(result.transfers.length, 0);

  assert.equal(result.upcomingExpenses.length, 1);
  assert.equal(result.upcomingExpenses[0].status, 'upcoming');
  assert.equal(result.upcomingExpenses[0].paidTransactionId, null);

  assert.equal(result.loans.length, 1);
  assert.equal(result.loans[0].notes.length, LIMITS.notesShort);

  assert.equal(result.deliveries.length, 1);
  assert.equal(result.deliveries[0].attachmentId, null);
  assert.equal(result.deliveries[0].attachment, null);

  assert.equal(result.counts.total, 5);
  assert.equal(result.counts.ignoredInvalid, 5);
});
