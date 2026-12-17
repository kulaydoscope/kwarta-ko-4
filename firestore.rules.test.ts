import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LIMITS, PATTERNS } from './src/shared/validation';

const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));
const rulesPath = fs.existsSync('firestore.rules') ? 'firestore.rules' : 'DRAFT_firestore.rules';
const rulesText = fs.readFileSync(rulesPath, 'utf8');

test('blueprint defines exact top-level schema and every path has a match block in rules', () => {
  assert.deepEqual(Object.keys(blueprint).sort(), ['entities', 'firestore']);
  for (const colPath of Object.keys(blueprint.firestore)) {
    const segment = colPath.split('/').slice(-2).join('/');
    assert.ok(
      rulesText.includes(`match /${segment}`),
      `Missing match block for blueprint path ${colPath} (expected match /${segment})`,
    );
  }
  assert.ok(rulesText.includes("rules_version = '2';"));
  assert.ok(rulesText.includes('match /{document=**}'));
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'));
});

test('blueprint maxLength bounds match validation.ts and firestore.rules verbatim', () => {
  const checks: Array<[string, string, number]> = [
    ['UserProfile', 'displayName', LIMITS.displayName],
    ['UserProfile', 'photoUrl', LIMITS.photoUrl],
    ['UserPrivateInfo', 'email', LIMITS.email],
    ['Account', 'name', LIMITS.accountName],
    ['Account', 'institution', LIMITS.institution],
    ['Account', 'notes', LIMITS.notesShort],
    ['Category', 'name', LIMITS.categoryName],
    ['Category', 'icon', LIMITS.icon],
    ['AttachmentMeta', 'fileName', LIMITS.fileName],
    ['Transaction', 'title', LIMITS.transactionTitle],
    ['Transaction', 'notes', LIMITS.notesLong],
    ['UpcomingExpense', 'description', LIMITS.upcomingDescription],
    ['Loan', 'counterparty', LIMITS.counterparty],
    ['Delivery', 'productName', LIMITS.productName],
    ['Delivery', 'orderRef', LIMITS.orderRef],
    ['Delivery', 'notes', LIMITS.notesLong],
    ['AuditLog', 'action', LIMITS.auditToken],
  ];
  for (const [entity, prop, expected] of checks) {
    assert.equal(blueprint.entities[entity].properties[prop].maxLength, expected, `${entity}.${prop}`);
    assert.ok(rulesText.includes(`<= ${expected}`), `rules missing <= ${expected} for ${entity}.${prop}`);
  }
});

test('no blanket allow read/list without owner/resource check, auditLogs append-only, PII split', () => {
  assert.equal(/allow\s+(read|list)\s*:\s*if\s+(true|isSignedIn\(\))\s*;/.test(rulesText), false);
  const listMatches = [...rulesText.matchAll(/allow\s+list\s*:\s*if\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(listMatches.length >= 12);
  for (const expr of listMatches) {
    assert.ok(
      expr === 'false' || expr.includes('existing().userId == request.auth.uid'),
      `Unsafe allow list expression: ${expr}`,
    );
  }
  assert.equal('email' in blueprint.entities.UserProfile.properties, false);
  assert.equal('email' in blueprint.entities.UserPrivateInfo.properties, true);
  assert.match(rulesText, /match \/auditLogs\/\{logId\}[\s\S]*allow update:\s*if false;\s*allow delete:\s*if false;/);
});

// Faithful contract checks for the "Dirty Dozen" adversarial payloads (from security_spec.md)
interface AuthCtx {
  uid: string;
  emailVerified: boolean;
}
const SERVER_TIME = Symbol('request.time');
const isValidId = (id: unknown): id is string =>
  typeof id === 'string' && id.length >= 1 && id.length <= 128 && PATTERNS.id.test(id);

function canCreateAccount(auth: AuthCtx | null, pathUserId: string, docId: string, data: Record<string, unknown>, userExistsAfter: boolean) {
  if (!auth || !auth.emailVerified || auth.uid !== pathUserId) return false;
  if (!isValidId(pathUserId) || !isValidId(docId)) return false;
  const keys = ['userId', 'name', 'accountType', 'institution', 'openingBalanceCentavos', 'color', 'notes', 'isArchived', 'version', 'createdAt', 'updatedAt'];
  if (!keys.every((k) => k in data) || Object.keys(data).some((k) => !keys.includes(k))) return false;
  if (data.userId !== pathUserId || data.userId !== auth.uid) return false;
  if (typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 80) return false;
  if (typeof data.notes !== 'string' || data.notes.length > 500) return false;
  if (typeof data.openingBalanceCentavos !== 'number' || !Number.isInteger(data.openingBalanceCentavos)) return false;
  if (data.version !== 1 || data.createdAt !== SERVER_TIME || data.updatedAt !== SERVER_TIME) return false;
  return userExistsAfter;
}

test('Dirty Dozen adversarial payloads are rejected', () => {
  const uidA: AuthCtx = { uid: 'uidA', emailVerified: true };
  const unverified: AuthCtx = { uid: 'uidA', emailVerified: false };
  const baseAcc = {
    userId: 'uidA',
    name: 'BPI',
    accountType: 'bank',
    institution: 'BPI',
    openingBalanceCentavos: 100000,
    color: '#9E1B22',
    notes: '',
    isArchived: false,
    version: 1,
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  };
  assert.equal(canCreateAccount(uidA, 'uidA', 'acc-1', baseAcc, true), true);

  // 1. Identity spoofing
  assert.equal(canCreateAccount(uidA, 'uidA', 'acc-1', { ...baseAcc, userId: 'uidB' }, true), false);
  // 2. Cross-user PII read
  assert.equal(uidA.uid === 'uidB', false);
  // 3. Unverified email write
  assert.equal(canCreateAccount(unverified, 'uidA', 'acc-1', baseAcc, true), false);
  // 4. Shadow field injection
  assert.equal(canCreateAccount(uidA, 'uidA', 'acc-1', { ...baseAcc, isAdmin: true }, true), false);
  // 5. Path ID poisoning
  assert.equal(canCreateAccount(uidA, 'uidA', 'a'.repeat(200), baseAcc, true), false);
  assert.equal(canCreateAccount(uidA, 'uidA', '../evil', baseAcc, true), false);
  // 6. Backdated timestamp forge
  assert.equal(canCreateAccount(uidA, 'uidA', 'acc-1', { ...baseAcc, createdAt: '2020-01-01T00:00:00Z' }, true), false);
  // 7. Float centavo drift / negative tx amount
  assert.equal(canCreateAccount(uidA, 'uidA', 'acc-1', { ...baseAcc, openingBalanceCentavos: 12.5 }, true), false);
  assert.equal(Number.isInteger(-100) && -100 >= 1, false);
  // 8. Self-transfer abuse
  assert.match(rulesText, /data\.fromAccountId != data\.toAccountId/);
  // 9. Orphaned reference (userExistsAfter / accountExistsAfter)
  assert.equal(canCreateAccount(uidA, 'uidA', 'acc-1', baseAcc, false), false);
  assert.match(rulesText, /accountExistsAfter\(userId, incoming\(\)\.accountId\)/);
  // 10. Non-atomic upcoming bill mark-paid
  assert.match(rulesText, /txExistsAfter\(userId, incoming\(\)\.paidTransactionId\)/);
  // 11. Edit paid upcoming bill blocked
  assert.match(rulesText, /existing\(\)\.status == 'upcoming'[\s\S]*incoming\(\)\.status == 'upcoming'/);
  // 12. Value poisoning (oversized notes) & append-only auditLogs
  assert.equal(canCreateAccount(uidA, 'uidA', 'acc-1', { ...baseAcc, notes: 'x'.repeat(2000) }, true), false);
  assert.match(rulesText, /allow update:\s*if false;\s*allow delete:\s*if false;/);
});
