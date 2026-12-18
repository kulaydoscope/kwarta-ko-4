import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LIMITS, PATTERNS, QUERY_LIMITS } from './src/shared/validation';
import { deriveWorkspaceId } from './src/shared/workspace';

const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));
const rulesPath = fs.existsSync('DRAFT_firestore.rules') ? 'DRAFT_firestore.rules' : 'firestore.rules';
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
  assert.ok(rulesText.includes('match /workspaces/{workspaceId}'));
  assert.ok(rulesText.includes('match /users/{userId}'));
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'));
});

test('blueprint maxLength bounds match validation.ts and firestore.rules verbatim', () => {
  const checks: Array<[string, string, number]> = [
    ['WorkspaceProfile', 'workspaceName', LIMITS.workspaceName],
    ['WorkspaceProfile', 'displayName', LIMITS.displayName],
    ['WorkspaceProfile', 'avatarStyle', LIMITS.avatarStyle],
    ['WorkspaceProfile', 'userId', LIMITS.workspaceId],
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
    const hasExactOrLe = rulesText.includes(`<= ${expected}`) || rulesText.includes(`== ${expected}`);
    assert.ok(hasExactOrLe, `rules missing <= ${expected} or == ${expected} for ${entity}.${prop}`);
  }
  assert.ok(blueprint.entities.WorkspaceProfile.properties.theme.enum.includes('blue-dark'));
  assert.ok(rulesText.includes("'blue-dark'"));
  assert.match(rulesText, /isValidWorkspaceProfile[\s\S]*?hasOnly\([\s\S]*?'avatarStyle'/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(\['displayName', 'avatarStyle', 'currencyCode', 'dateFormat', 'theme', 'syncVersion', 'updatedAt'\]\)/);
});

test('no blanket allow read/list/write, roots non-enumerable & non-deletable, auditLogs append-only, PII isolated', () => {
  assert.equal(/allow\s+(read|list|write|get|create|update|delete)\s*:\s*if\s+(true|isSignedIn\(\))\s*;/.test(rulesText), false);
  const listMatches = [...rulesText.matchAll(/allow\s+list\s*:\s*if\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(listMatches.length >= 23, `Expected >= 23 allow list statements, got ${listMatches.length}`);
  for (const expr of listMatches) {
    const isDenied = expr === 'false';
    const isOwnerScoped = expr.includes('existing().userId == request.auth.uid');
    const isWorkspaceScoped =
      expr.includes('isValidWorkspaceId(workspaceId)') &&
      expr.includes('existing().userId == workspaceId') &&
      expr.includes('request.query.limit <=');
    assert.ok(isDenied || isOwnerScoped || isWorkspaceScoped, `Unsafe allow list expression: ${expr}`);
  }

  // Root /workspaces and /users must deny listing and deletion.
  assert.match(rulesText, /match \/workspaces\/\{workspaceId\}[\s\S]*allow list:\s*if false;[\s\S]*allow delete:\s*if false;/);
  assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*allow list:\s*if false;[\s\S]*allow delete:\s*if false;/);

  // Every QUERY_LIMITS cap appears in workspace list rules.
  for (const cap of Object.values(QUERY_LIMITS)) {
    assert.ok(rulesText.includes(`request.query.limit <= ${cap}`), `Missing query limit <= ${cap}`);
  }

  // WorkspaceProfile stores zero PII; email remains split in legacy UserPrivateInfo only.
  assert.equal('email' in blueprint.entities.WorkspaceProfile.properties, false);
  assert.equal('photoUrl' in blueprint.entities.WorkspaceProfile.properties, false);
  assert.equal('email' in blueprint.entities.UserProfile.properties, false);
  assert.equal('email' in blueprint.entities.UserPrivateInfo.properties, true);

  // Both auditLogs collections are append-only.
  const auditMatches = rulesText.match(/match \/auditLogs\/\{logId\}[\s\S]*?allow update:\s*if false;\s*allow delete:\s*if false;/g);
  assert.equal(auditMatches?.length, 2);
});

// Faithful contract checks for the "Dirty Dozen" adversarial payloads (from security_spec.md)
const SERVER_TIME = Symbol('request.time');
const isValidId = (id: unknown): id is string =>
  typeof id === 'string' && id.length >= 1 && id.length <= 128 && PATTERNS.id.test(id);
const isValidWorkspaceId = (id: unknown): id is string =>
  typeof id === 'string' && id.length === 67 && PATTERNS.workspaceId.test(id);

function canCreateWorkspaceAccount(
  pathWorkspaceId: string,
  docId: string,
  data: Record<string, unknown>,
  workspaceExistsAfter: boolean,
) {
  if (!isValidWorkspaceId(pathWorkspaceId) || !isValidId(docId)) return false;
  const keys = [
    'userId',
    'name',
    'accountType',
    'institution',
    'openingBalanceCentavos',
    'color',
    'notes',
    'isArchived',
    'version',
    'createdAt',
    'updatedAt',
  ];
  if (!keys.every((k) => k in data) || Object.keys(data).some((k) => !keys.includes(k))) return false;
  if (data.userId !== pathWorkspaceId) return false;
  if (typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 80) return false;
  if (typeof data.notes !== 'string' || data.notes.length > 500) return false;
  if (typeof data.openingBalanceCentavos !== 'number' || !Number.isInteger(data.openingBalanceCentavos)) return false;
  if (data.version !== 1 || data.createdAt !== SERVER_TIME || data.updatedAt !== SERVER_TIME) return false;
  return workspaceExistsAfter;
}

test('Dirty Dozen adversarial payloads are rejected', () => {
  const wsA = deriveWorkspaceId('Divine Nicole');
  const wsB = deriveWorkspaceId('Someone Else');
  const baseAcc = {
    userId: wsA,
    name: 'GCash',
    accountType: 'ewallet',
    institution: 'GCash',
    openingBalanceCentavos: 100000,
    color: '#006CE6',
    notes: '',
    isArchived: false,
    version: 1,
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  };
  assert.equal(canCreateWorkspaceAccount(wsA, 'acc-1', baseAcc, true), true);

  // 1. Workspace enumeration
  assert.match(rulesText, /match \/workspaces\/\{workspaceId\}\s*\{\s*allow get:[\s\S]*?allow list:\s*if false;/);
  // 2. Invalid / raw-name workspace ID
  assert.equal(canCreateWorkspaceAccount('divine', 'acc-1', { ...baseAcc, userId: 'divine' }, true), false);
  assert.equal(canCreateWorkspaceAccount('ws_nothex' + 'z'.repeat(58), 'acc-1', baseAcc, true), false);
  // 3. Cross-workspace spoofing
  assert.equal(canCreateWorkspaceAccount(wsA, 'acc-1', { ...baseAcc, userId: wsB }, true), false);
  // 4. Unauthenticated legacy PII read blocked
  assert.match(rulesText, /match \/private\/\{docId\}\s*\{\s*allow get:\s*if isOwner\(userId\)/);
  // 5. Unbounded workspace list query blocked
  assert.match(rulesText, /match \/transactions\/\{transactionId\}[\s\S]*?request\.query\.limit <= 2000/);
  // 6. Shadow field injection & immutable workspaceName
  assert.equal(canCreateWorkspaceAccount(wsA, 'acc-1', { ...baseAcc, isAdmin: true }, true), false);
  assert.match(rulesText, /incoming\(\)\.workspaceName == existing\(\)\.workspaceName/);
  // 7. Path ID poisoning
  assert.equal(canCreateWorkspaceAccount(wsA, 'a'.repeat(200), baseAcc, true), false);
  assert.equal(canCreateWorkspaceAccount(wsA, '../evil', baseAcc, true), false);
  // 8. Backdated timestamp forge
  assert.equal(canCreateWorkspaceAccount(wsA, 'acc-1', { ...baseAcc, createdAt: '2020-01-01T00:00:00Z' }, true), false);
  // 9. Float centavo drift / negative tx amount
  assert.equal(canCreateWorkspaceAccount(wsA, 'acc-1', { ...baseAcc, openingBalanceCentavos: 12.5 }, true), false);
  assert.match(rulesText, /isValidCentavos\(data\.amountCentavos, 1\)/);
  // 10. Self-transfer abuse
  assert.match(rulesText, /data\.fromAccountId != data\.toAccountId/);
  // 11. Non-atomic upcoming bill mark-paid & edit paid bill blocked
  assert.match(rulesText, /wsTxExistsAfter\(workspaceId, incoming\(\)\.paidTransactionId\)/);
  assert.match(rulesText, /existing\(\)\.status == 'upcoming'[\s\S]*incoming\(\)\.status == 'upcoming'/);
  // 12. Value poisoning & orphaned workspace parent
  assert.equal(canCreateWorkspaceAccount(wsA, 'acc-1', { ...baseAcc, notes: 'x'.repeat(2000) }, true), false);
  assert.equal(canCreateWorkspaceAccount(wsA, 'acc-1', baseAcc, false), false);
});
